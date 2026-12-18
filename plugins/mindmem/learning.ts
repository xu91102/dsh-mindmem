/** Optional client-side learning lease coordinator. Delegates universal vs dynamically loaded repair mode. */
import type { DatabaseSync } from 'node:sqlite'
import { loadClientConfig, type ClientMemoryConfig } from './config.ts'
import { warn } from './core/diagnostics.ts'
import { memoryAccess } from './intent.ts'
import type { StateUpdate } from './project-state.ts'
import { safe } from './llm.ts'
import { hash, initialize, noteSession, open, transaction, type Client } from './store.ts'
import {
  digestText,
  runUniversalPrompt,
  runUniversalStop,
  type Proposal,
  type TurnContext,
} from './universal.ts'

export { ask } from './llm.ts'

/** A config change (including an unreadable profile) cannot strand a writable turn in the other store. */
function revokeOtherStore(client: Client, project: string, id: string, sharedStore: boolean) {
  const other = open(client, 'existing', { sharedStore: !sharedStore })
  if (!other) return
  try {
    other.exec('PRAGMA busy_timeout = 1200')
    if (other.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='turns'").get()
      && other.prepare('SELECT 1 FROM turns WHERE project = ? AND session = ?').get(project, id)) {
      other.prepare('DELETE FROM turns WHERE project = ? AND session = ?').run(project, id)
    }
  } finally {
    other.close()
  }
}

/** Pending proposals are private to a client even when the notes themselves are shared. */
export async function learn(
  client: Client, cwd: string, session: string, event: Record<string, unknown>,
  path: string | undefined, command: boolean, config: ClientMemoryConfig | undefined | null,
): Promise<Record<string, unknown> | undefined> {
  // Leave time for revision checks, SQLite and the host reply inside the hook's 55-second limit.
  const budget = AbortSignal.timeout(48000)
  const stop = event.hook_event_name === 'Stop'
  const prompt = typeof event.prompt === 'string' ? event.prompt.trim() : ''
  const access = command || Buffer.byteLength(prompt) > 16384 ? 'off' : memoryAccess(prompt)
  const cancel = !stop && access !== 'learn'
  const project = hash(cwd)
  const id = hash(JSON.stringify([client, session]))
  const sharedStore = config?.sharedStore ?? process.env.MINDMEM_SHARED_STORE === '1'
  const owner = noteSession(client, session, { sharedStore })
  revokeOtherStore(client, project, id, sharedStore)
  const fallback = config !== null && (!config?.model || access === 'read') ? undefined : {}
  const mode = !cancel && !stop && config?.model ? 'write' : 'existing'
  const db = open(client, mode, { sharedStore })
  if (!db) return fallback
  let claim: string | undefined
  try {
    db.exec('PRAGMA busy_timeout = 1200')
    if (mode === 'existing' && !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='turns'").get()) return fallback
    const stamp = Date.now()
    const active = () => !db.prepare('SELECT 1 FROM paused WHERE project = ?').get(project)
    const lookup = () => db.prepare('SELECT data FROM turns WHERE project = ? AND session = ?').get(project, id)?.data
    const clear = () => db.prepare('DELETE FROM turns WHERE project = ? AND session = ?').run(project, id)
    const save = (data: string) => db.prepare('INSERT OR REPLACE INTO turns VALUES (?,?,?,?)').run(project, id, stamp, data)
    if (!config?.model || cancel) {
      clear()
      return fallback
    }
    const endpoint = config.model
    const profile = config.repair
    const settings = config.digest
    const ticket = JSON.stringify({ claim: digestText(JSON.stringify([settings, stamp, process.hrtime.bigint().toString()])) })
    const previous = transaction(db, () => {
      initialize(db, { archive: config.archive })
      db.exec('CREATE TABLE IF NOT EXISTS turns(project TEXT, session TEXT, time INTEGER, data TEXT, PRIMARY KEY(project,session)) STRICT')
      db.prepare('DELETE FROM turns WHERE time < ? OR time > ?').run(stamp - 3600000, stamp)
      const data = lookup()
      clear()
      if (!active() || (stop && typeof data !== 'string')) return
      let parsed: Record<string, unknown> & { settings: string; proposal?: Proposal; updates?: StateUpdate[] } = { settings }
      if (stop) {
        // Commit the revocation even when the pending row cannot be decoded.
        try { parsed = JSON.parse(String(data)) } catch (error) {
          warn('pending turn', error)
          return
        }
        if (parsed?.settings !== settings) return
      }
      save(ticket)
      return parsed
    })
    if (!previous) return {}
    claim = ticket
    const current = () => {
      if (!active() || lookup() !== ticket) return false
      const live = loadClientConfig(path, cwd)
      return live?.digest === settings && (live.sharedStore ?? process.env.MINDMEM_SHARED_STORE === '1') === sharedStore
    }
    const ctx: TurnContext = { db, cwd, project, owner, config, endpoint, settings, budget, current, clear, save, transaction }
    if (!stop) {
      if (!profile) return await runUniversalPrompt(ctx, prompt, stamp)
      const { runRepairPrompt } = await import('./repair-loop.ts')
      return await runRepairPrompt(ctx, profile, sharedStore, prompt, stamp)
    }
    if (typeof event.last_assistant_message !== 'string' || !event.last_assistant_message.trim() || !safe(event.last_assistant_message)) {
      transaction(db, () => { if (lookup() === ticket) clear() })
      return {}
    }
    if (!profile) return runUniversalStop(ctx, previous.proposal, previous.updates)
    const { runRepairStop } = await import('./repair-loop.ts')
    return await runRepairStop(ctx, profile, previous as Parameters<typeof runRepairStop>[2], event.stop_hook_active)
  } catch (error) {
    if (claim) {
      // A newer prompt may have replaced this claim while the model was running.
      try {
        db.prepare('DELETE FROM turns WHERE project = ? AND session = ? AND data = ?').run(project, id, claim)
      } catch (cleanupError) {
        warn('turn cleanup', cleanupError)
      }
    }
    throw error
  } finally {
    db.close()
  }
}
