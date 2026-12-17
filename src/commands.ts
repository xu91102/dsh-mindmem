/** Explicit memory commands, scope helpers, and proposal validation. */
import type { Context } from '@deepseek-ai/cordis'
import type { ModelSelection } from '@deepseek-ai/dsh-agent'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import type { Config } from './config.ts'
import { privateInput } from './intake.ts'
import type { Choice, Evidence } from './reasoner.ts'
import { revision } from './slots.ts'
import { fingerprint, keySchema, Projects, sensitive, type MindMemEntry } from './state.ts'
import { verify, verifyAll } from './verify.ts'

export interface Pending {
  unavailable?: Set<string>
  route?: ModelSelection
  manual: boolean
  message: UserMessage
  cwd: string
  previous: MindMemEntry | undefined
  fact: Pick<MindMemEntry, 'key' | 'kind' | 'slot' | 'cue' | 'spans'> & { quote: string }
  sourceTask?: string
  source?: { seq: number; time: number; start: number; spans?: MindMemEntry['spans'] }
}

export const conflict = 'Memory changed. Review it before retrying.'
export const usage = 'memory list | search <query> | show <key> | set <key> <text> | pin <key> | unpin <key> | forget <key>. Keys: name, lesson:name, global:name.'

export function sameScope(a: string, b: string) {
  if (a.startsWith('global:') || b.startsWith('global:')) return a.startsWith('global:') && b.startsWith('global:')
  if (a.startsWith('lesson:') || b.startsWith('lesson:')) return a.startsWith('lesson:') && b.startsWith('lesson:')
  return true
}

export function proposal(choice: Choice | undefined, task: string, entries: MindMemEntry[], verified: Evidence[]) {
  if (!choice?.remember) return
  const fact = { ...choice.remember }
  const verbatim = fact.spans?.length === 2
    ? fact.spans.every(s => s.start + s.length <= task.length)
      && task.slice(fact.spans[0]!.start, fact.spans[0]!.start + fact.spans[0]!.length)
      + ' … ' + task.slice(fact.spans[1]!.start, fact.spans[1]!.start + fact.spans[1]!.length) === fact.quote
    : task.includes(fact.quote)
  if (!verbatim || sensitive(JSON.stringify(fact)) || privateInput(fact.quote)) return
  if (fact.key.startsWith('global:')) return
  if (fact.kind === 'lesson' && !fact.key.includes(':')) {
    if (choice.update) return
    fact.key = 'lesson:' + fact.key
  }
  if (fact.key.startsWith('lesson:')) fact.kind = 'lesson'
  const known = entries.find(item => item.key === fact.key)
  if (choice.update) {
    if (!known || known.sourceKind === 'execution' || known.pinned || known.manual !== false || !verified.some(item => item.key === fact.key)) return
    return { fact, previous: known }
  }
  if (known) {
    if (known.manual !== false || known.pinned) return
    // A reused topic slug is insufficient evidence of a correction.
    fact.key += '-' + fingerprint(fact.quote).slice(0, 16)
    if (entries.some(item => item.key === fact.key)) return
  }
  return { fact, previous: undefined }
}

export function present(
  rows: Evidence[], config: Config, interactive: boolean,
  renderFn: (entries: Evidence[], budget: number, listing: boolean) => string | undefined,
) {
  if (!rows.length) return 'No verified project memories.'
  if (!interactive) return renderFn(rows, config.maxContextBytes, true) ?? 'Memory exceeds context limit.'
  return rows.map(({ key, quote, session, seq, time, pinned, sourceKind, staleFiles, filesUnverified, feedback, rejectedEdits }) => {
    const tags = [
      ...(rejectedEdits ? ['补丁未通过', ...rejectedEdits.map(edit => edit.reason)] : sourceKind === 'execution' ? ['execution'] : []),
      ...(filesUnverified ? ['文件版本未核验'] : []),
      ...(feedback ? ['复用成功 ' + feedback.successCount + ' 次，失败 ' + feedback.failureCount + ' 次' + (feedback.needsReview ? '，待复核' : '')] : []),
      ...(staleFiles?.length ? ['stale: ' + staleFiles.join(', ')] : []),
    ]
    const origin = '来源 ' + session + ' #' + String(seq) + (tags.length ? ' [' + tags.join(', ') + ']' : '') + ' · ' + new Date(time).toISOString()
    return [pinned ? key + ' [pinned]' : key, quote, origin].join('\n')
  }).join('\n\n')
}

export async function manage(
  ctx: Context, projects: Projects, config: Config, cwd: string, task: string,
  entries: MindMemEntry[], signal: AbortSignal, interactive: boolean,
  renderFn: (entries: Evidence[], budget: number, listing: boolean) => string | undefined,
) {
  signal.throwIfAborted()
  const match = /^memory (set|forget|show|search|list|pin|unpin)(?: (.+))?$/u.exec(task)
  const arg = match?.[2]
  if (task === 'memory list' || (match?.[1] === 'search' && arg)) {
    const verified = await verifyAll(ctx, cwd, entries, signal, config.verifiedPatchTools, config.learnPatchFailures)
    let pool = verified
    if (match?.[1] === 'search' && arg && config.archiveEvicted) {
      const archived = await projects.readArchive(cwd)
      const activeKeys = new Set(entries.map(item => item.key))
      const extra = await verifyAll(ctx, cwd, archived.filter(item => !activeKeys.has(item.key)), signal, config.verifiedPatchTools, config.learnPatchFailures)
      pool = [...verified, ...extra]
    }
    const rows = arg ? await projects.candidates(arg, pool, config.maxCandidates) : verified
    const activeRevs = new Set((await projects.read(cwd)).map(revision))
    const archiveRevs = config.archiveEvicted ? new Set((await projects.readArchive(cwd)).map(revision)) : new Set<string>()
    signal.throwIfAborted()
    return present(rows.filter(item => activeRevs.has(revision(item)) || archiveRevs.has(revision(item))), config, interactive, renderFn)
  }
  if (!arg) return usage
  const [name, ...words] = arg.split(' ')
  const parsed = keySchema.safeParse(name)
  if (!parsed.success) return usage
  const key = parsed.data
  const previous = entries.find(item => item.key === key) ?? (match[1] === 'show' && !config.archiveEvicted ? undefined : await projects.forManagement(cwd, key))
  if (match[1] === 'set') {
    const quote = words.join(' ').trim()
    if (!quote) return usage
    if (privateInput(task) || privateInput(quote)) return 'Only local, non-sensitive memory commands are supported.'
    if (!previous && entries.filter(item => sameScope(item.key, key) && item.pinned).length >= config.maxEntries) {
      return 'Project memory is full of pinned entries. Unpin or forget one first.'
    }
    let kind: MindMemEntry['kind'] = 'project'
    if (key.startsWith('global:')) kind = 'preference'
    else if (key.startsWith('lesson:')) kind = 'lesson'
    const fact: Pending['fact'] = { key, quote, cue: quote, kind }
    if (Buffer.byteLength(JSON.stringify(fact)) > config.maxContextBytes) return 'Project memory too large.'
    return { fact, previous }
  }
  if (words.length || match[1] === 'list') return usage
  if (!previous) return 'Project memory not found.'
  if (match[1] === 'show') {
    const item = await verify(ctx, cwd, previous, signal, config.verifiedPatchTools, config.learnPatchFailures)
    const activeValid = item && (await projects.read(cwd)).some(row => revision(row) === revision(item))
    const archiveValid = !activeValid && item && config.archiveEvicted
      && (await projects.readArchive(cwd)).some(row => revision(row) === revision(item))
    signal.throwIfAborted()
    return (activeValid || archiveValid) ? present([item], config, interactive, renderFn) : 'Missing source.'
  }
  if (match[1] === 'pin' || match[1] === 'unpin') {
    const pinned = match[1] === 'pin'
    if (!await projects.setPinned(cwd, key, previous, pinned)) {
      const archived = config.archiveEvicted && (await projects.readArchive(cwd)).some(row => revision(row) === revision(previous))
      return archived ? 'Project memory not found.' : conflict
    }
    return pinned ? 'Project memory pinned.' : 'Project memory unpinned.'
  }
  if (!await projects.change(cwd, key, previous)) return conflict
  return 'Project memory removed. Previous session logs are unchanged.'
}
