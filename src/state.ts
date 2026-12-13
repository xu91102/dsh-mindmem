/** One bounded project state per canonical working directory. */
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { defineDomain, domainTable, type Domain } from '@deepseek-ai/dsh-storage-domain'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import { z } from 'zod'
import { dimension, revision, type Slot } from './slots.ts'
import { prepareSearch, type loadEncoder } from './retrieval.ts'

/** Stable user-addressable name, unique within a project. */
export const keySchema = z.string().regex(/^(?:(?:global|lesson):)?[\p{L}\p{N}_.-]+$/u)

/** Direct evidence and its inferred retrieval cue. */
export const factSchema = z.strictObject({
  key: keySchema,
  kind: z.enum(['preference', 'project', 'decision', 'lesson', 'collaboration', 'goal']),
  slot: dimension.optional(),
  cue: z.string().trim().min(1),
  quote: z.string().trim().min(1),
})

const entry = factSchema.omit({ quote: true }).extend({
  synthesis: z.strictObject({
    dimension, cue: z.string().trim().min(1), links: z.array(z.string().min(1)).min(1),
  }).nullable().optional(),
  vector: z.array(z.number().min(-1).max(1)).length(512).optional(),
  digest: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  start: z.int().nonnegative(), length: z.int().positive(),
  session: z.string().min(1), seq: z.int().nonnegative(), time: z.int().nonnegative(),
})

/** A quote is usable only with its exact source event. */
export type MindMemEntry = z.infer<typeof entry>

/** Memory revisions are independent of the Session format. */
export const spec = defineDomain({
  name: 'mindmem', version: 1, layout: 'per-record',
  tables: { projects: domainTable<string, MindMemEntry[]>(z.array(entry)) },
})

/**
 * Screen common credential formats before auxiliary dispatch or storage.
 * @param text - Candidate text.
 * @returns Whether to exclude the message.
 */
export function sensitive(text: string): boolean {
  return /(?:password|passwd|secret|api[ _-]?key|token|bearer|密码|密钥|口令|私钥|令牌|-----BEGIN)/iu.test(text)
    || /(?:\bsk-|\bgh[pousr]_|github_pat_|AKIA[A-Z0-9]{16}|:\/\/[^\s/]+:[^\s/]+@)/iu.test(text)
}

/**
 * Ignore attachments, model text, and injected context.
 * @param message - Candidate user-role message.
 * @returns The complete text for an eligible direct message.
 */
export function directText(message: UserMessage): string | undefined {
  if (message.source.kind !== 'user' || message.content.some(block => block.type !== 'text')) return
  const text = message.content.filter(block => block.type === 'text').map(block => block.text).join('').trim()
  if (text && !sensitive(text)) return text
}

/** Serialize read-modify-write operations through durable publication, including across concurrent turns. */
export class Projects {
  private tail = Promise.resolve()
  constructor(
    private readonly domain: Domain<typeof spec>,
    private readonly limit: number,
    private readonly maxAgeMs: number,
    private readonly encoder: Awaited<ReturnType<typeof loadEncoder>>,
  ) {}

  /**
   * Read after previously scheduled mutations.
   * @param cwd - Original local directory.
   * @returns Unexpired entries, newest first.
   */
  async read(cwd: string): Promise<MindMemEntry[]> {
    await this.tail
    const now = Date.now()
    const table = this.domain.table('projects')
    return [fingerprint(cwd), 'lesson:' + fingerprint(cwd), 'global'].flatMap(id =>
      (table.get(id) ?? []).filter(item => bucket(cwd, item.key) === id
        && item.time <= now && now - item.time <= this.maxAgeMs).slice(0, this.limit))
      .sort((a, b) => b.time - a.time)
  }

  /**
   * Narrow the index before sending any state to the selector.
   * @param task - Query to embed locally.
   * @param entries - Scope-checked rows.
   * @param limit - Candidate budget.
   * @param prepare - Use linked recall only after the caller has verified the quotes.
   * @returns Ranked rows.
   */
  async candidates<T extends MindMemEntry>(
    task: string, entries: T[], limit: number, prepare: typeof prepareSearch<T> = prepareSearch,
  ): Promise<T[]> {
    const query = entries.length ? await this.encoder?.encode(task) : undefined
    return prepare(entries)(task, query, limit)
  }

  /**
   * Update only the revision seen by the initiating request.
   * @param cwd - Original local directory.
   * @param key - User-addressable memory key.
   * @param previous - Revision seen before selection, absent for new keys.
   * @param value - Replacement with transient quote and write origin, absent for deletion.
   * @returns False if a concurrent correction won.
   */
  change(
    cwd: string, key: string, previous: MindMemEntry | undefined, value?: MindMemEntry & { quote: string; manual: boolean },
  ): Promise<boolean> {
    const table = this.domain.table('projects')
    const id = bucket(cwd, key)
    const pending = this.tail.then(async () => {
      const entries = table.get(id) ?? []
      const current = entries.find(item => item.key === key && Date.now() - item.time <= this.maxAgeMs)
      if (current?.session !== previous?.session || current?.seq !== previous?.seq) return false
      const rest = entries.filter(item => item.key !== key && Date.now() - item.time <= this.maxAgeMs)
      if (value) {
        const { quote, manual, ...row } = value
        const digest = fingerprint(quote)
        if (!manual && !current && rest.some(item => item.digest === digest)) return true
        const vector = await this.encoder?.encode(row.cue + '\n' + quote)
        rest.unshift({ ...row, digest, vector })
      }
      if (rest.length) await table.put(id, rest.slice(0, this.limit))
      else await table.delete(id)
      return true
    })
    this.tail = pending.then(() => {}, () => { /* The initiating caller reports the write failure. */ })
    return pending
  }

  /**
   * Publish consolidated interpretations only against the exact revisions sent to the model.
   * @param cwd - Original project directory.
   * @param window - Same-scope verified evidence.
   * @param updates - Source-linked interpretations anchored in the window.
   */
  async consolidate(cwd: string, window: MindMemEntry[], updates: Slot[]): Promise<void> {
    const table = this.domain.table('projects')
    const [first] = window
    assert(first)
    const id = bucket(cwd, first.key)
    const pending = this.tail.then(async () => {
      const entries = table.get(id) ?? []
      const revisions = new Map(window.map(item => [item.key, revision(item)]))
      if (window.some(item => !entries.some(row => revision(row) === revision(item)))) return
      const next = entries.map((row) => {
        if (!revisions.has(row.key)) return row
        const update = updates.find(item => item.key === row.key)
        if (!update) return { ...row, synthesis: row.synthesis ?? null }
        const { dimension, cue, sources } = update
        const links = sources.map((key) => {
          const reference = revisions.get(key)
          assert(reference)
          return reference
        })
        return { ...row, synthesis: { dimension, cue, links } }
      })
      await table.put(id, next)
    })
    this.tail = pending.catch(() => { /* The background job reports publication failures. */ })
    await pending
  }

  /** Drain accepted writes before releasing the backend. */
  async close(): Promise<void> {
    await this.tail
    await this.encoder?.close()
    await this.domain.close()
  }
}

function bucket(cwd: string, key: string) {
  if (key.startsWith('global:')) return 'global'
  return (key.startsWith('lesson:') ? 'lesson:' : '') + fingerprint(cwd)
}

/**
 * Check immutable source content as well as the event coordinates.
 * @param text - Original text or project path.
 * @returns SHA-256 digest.
 */
export function fingerprint(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}
