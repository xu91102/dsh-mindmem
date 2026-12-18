/** One bounded project state per canonical working directory. */
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { defineDomain, domainTable, type Domain } from '@deepseek-ai/dsh-storage-domain'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import { z } from 'zod'
import { dimension, revision, type Slot } from './slots.ts'
import { prepareSearch, type loadEncoder, type RankCache } from './retrieval.ts'
import { sensitive } from '../plugins/mindmem/sensitive.ts'
import { canAutoOverwrite, MAX_ARCHIVE_ENTRIES } from '../plugins/mindmem/core/policy.ts'

export { sensitive } from '../plugins/mindmem/sensitive.ts'

/** Stable user-addressable name, unique within a project. */
export const keySchema = z.string().regex(/^(?:(?:global|lesson):)?[\p{L}\p{N}_.-]+$/u)

/** Direct evidence and its inferred retrieval cue. */
export const factSchema = z.strictObject({
  key: keySchema,
  kind: z.enum(['preference', 'project', 'decision', 'lesson', 'collaboration', 'goal']),
  slot: dimension.optional(),
  cue: z.string().trim().min(1),
  quote: z.string().trim().min(1),
  spans: z.array(z.strictObject({
    start: z.int().nonnegative(),
    length: z.int().positive(),
  })).min(2).max(2).optional(),
})

export const evidenceAnchor = z.strictObject({
  seq: z.int().nonnegative(),
  time: z.int().nonnegative(),
  type: z.enum(['tool/call', 'tool/result']),
  digest: z.string().regex(/^[a-f0-9]{64}$/u),
})

/** Verified execution event anchor referenced by a post-turn lesson. */
export type EvidenceAnchor = z.infer<typeof evidenceAnchor>

export const fileRef = z.strictObject({
  path: z.string().trim().min(1),
  digest: z.string().regex(/^[a-f0-9]{64}$/u),
})

/** Repo-relative file digest snapshot used to detect stale lessons on recall. */
export type FileRef = z.infer<typeof fileRef>

export const sourceKindSchema = z.enum(['user', 'command', 'execution'])

/** Origin track for a persisted memory record. */
export type SourceKind = z.infer<typeof sourceKindSchema>

const entry = factSchema.omit({ quote: true }).extend({
  synthesis: z.strictObject({
    dimension, cue: z.string().trim().min(1), links: z.array(z.string().min(1)).min(1),
  }).nullable().optional(),
  pinned: z.boolean().optional(),
  manual: z.boolean().optional(),
  sourceKind: sourceKindSchema.optional(),
  // Earlier feedback includes tool outages and checks on other requests.
  verifiedReplays: z.strictObject({
    passed: z.int().nonnegative(), failed: z.int().nonnegative(),
  }).optional(),
  feedback: z.strictObject({
    successCount: z.int().nonnegative(), failureCount: z.int().nonnegative(),
    lastAttemptAt: z.int().nonnegative(), lastVerifiedAt: z.int().nonnegative().optional(),
    needsReview: z.boolean(),
  }).optional(),
  evidence: z.array(evidenceAnchor).min(1).max(4).optional(),
  fileRefs: z.array(fileRef).max(6).optional(),
  filesUnverified: z.literal(true).optional(),
  vector: z.array(z.number().min(-1).max(1)).length(512).optional(),
  digest: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  start: z.int().nonnegative(), length: z.int().positive(),
  session: z.string().min(1), seq: z.int().nonnegative(), time: z.int().nonnegative(),
}).superRefine((val, ctx) => {
  if (val.sourceKind !== 'execution') return
  if (!val.key.startsWith('lesson:')) {
    ctx.addIssue({ code: 'custom', path: ['key'], message: 'Execution entries require a lesson: key' })
  }
  if (val.kind !== 'lesson') {
    ctx.addIssue({ code: 'custom', path: ['kind'], message: 'Execution entries require lesson kind' })
  }
  if (!val.evidence?.length) {
    ctx.addIssue({ code: 'custom', path: ['evidence'], message: 'Execution entries require >= 1 evidence anchor' })
  }
})

/** A quote is usable only with its exact source event. */
export type MindMemEntry = z.infer<typeof entry>

/** Only automatic execution sources can belong to the reserved patch namespace. */
export function isPatch(row: Pick<MindMemEntry, 'sourceKind' | 'key'>) {
  return row.sourceKind === 'execution' && /^lesson:(?:patch|rejected)-[a-f0-9]{24}-[a-f0-9]{32}$/u.test(row.key)
}

/** Memory revisions are independent of the Session format. */
export const spec = defineDomain({
  name: 'mindmem', version: 5, compatibleVersions: [1, 2, 3, 4], layout: 'per-record',
  tables: {
    projects: domainTable<string, MindMemEntry[]>(z.array(entry)),
    vectors: domainTable<string, number[]>(z.array(z.number().min(-1).max(1)).length(512)),
    archive: domainTable<string, MindMemEntry[]>(z.array(entry)),
    // The backend commits one key at a time. Removing this before-image commits a move.
    undo: domainTable<string, { active: MindMemEntry[]; cold: MindMemEntry[] }>(
      z.strictObject({ active: z.array(entry), cold: z.array(entry) }),
    ),
  },
})

const MAX_ARCHIVE_PER_BUCKET = MAX_ARCHIVE_ENTRIES

/**
 * Ignore attachments, model text, and injected context without filtering credentials.
 * @param message - Candidate user-role message.
 * @returns Trimmed text for an eligible direct message.
 */
export function rawDirectText(message: UserMessage): string | undefined {
  if (message.source.kind !== 'user' || message.content.some(block => block.type !== 'text')) return
  const text = message.content.filter(block => block.type === 'text').map(block => block.text).join('').trim()
  if (text) return text
}

/**
 * Ignore attachments, model text, injected context, and credential-bearing turns.
 * @param message - Candidate user-role message.
 * @returns The complete text for an eligible direct message.
 */
export function directText(message: UserMessage): string | undefined {
  const text = rawDirectText(message)
  if (text && !sensitive(text)) return text
}

/** Serialize read-modify-write operations through durable publication, including across concurrent turns. */
export class Projects {
  private tail = Promise.resolve()
  private index: RankCache = {}
  private cleanupDeferred = false
  constructor(
    private readonly domain: Domain<typeof spec>,
    private readonly limit: number,
    private readonly maxAgeMs: number,
    private readonly encoder: Awaited<ReturnType<typeof loadEncoder>>,
    private readonly archiveEvicted = false,
    private readonly warnCleanup?: () => void,
  ) {
    if (domain.table('undo').size || domain.table('vectors').size) {
      this.tail = this.recover()
      void this.tail.catch(() => { /* All operations await recovery before serving data. */ })
    }
  }

  private async replace(table: 'projects' | 'archive', id: string, rows: MindMemEntry[]) {
    const bucket = this.domain.table(table)
    if (rows.length) await bucket.put(id, rows)
    else await bucket.delete(id)
  }

  private async recover() {
    const undo = this.domain.table('undo')
    for (const [id, { active, cold }] of undo.entries()) {
      await this.replace('projects', id, active)
      await this.replace('archive', id, cold)
      await undo.delete(id)
    }
    await this.sweepVectors()
  }

  /** Cleanup occurs after publication. Retrying it must never undo an accepted edit. */
  private async removeVectors(keys: string[]) {
    this.cleanupDeferred = false
    if (!keys.length) return
    try {
      await this.domain.table('vectors').deleteMany(keys)
    } catch {
      this.cleanupDeferred = true
      this.warnCleanup?.()
    }
  }

  private async sweepVectors() {
    const vectors = this.domain.table('vectors')
    const unused = new Set(vectors.keys())
    for (const name of ['projects', 'archive'] as const) {
      for (const [, rows] of this.domain.table(name).entries()) {
        for (const row of rows) unused.delete(revision(row))
      }
    }
    await this.removeVectors([...unused])
  }

  private enqueue<T>(job: () => Promise<T>) {
    const pending = this.tail.then(job)
    this.tail = pending.then(() => {}, error => {
      // Never serve a partially restored move. Reopening retries durable recovery.
      if (this.domain.table('undo').size) throw error
    })
    void this.tail.catch(() => { /* Readers and queued writers observe the failure. */ })
    return pending
  }

  get rankCache(): RankCache {
    return this.index
  }

  /**
   * Read after previously scheduled mutations.
   * @param cwd - Original local directory.
   * @returns Unexpired entries, newest first.
   */
  async read(cwd: string): Promise<MindMemEntry[]> {
    await this.tail
    return this.snapshot(cwd, Date.now())
  }

  /** Read cold-archived entries evicted past the active window when `archiveEvicted` is enabled. */
  async readArchive(cwd: string): Promise<MindMemEntry[]> {
    await this.tail
    return this.coldSnapshot(cwd, Date.now())
  }

  /** Read both tiers at one point so a concurrent move cannot omit or duplicate an entry. */
  async readLocal(cwd: string) {
    await this.tail
    const now = Date.now()
    return { active: this.snapshot(cwd, now), cold: this.coldSnapshot(cwd, now) }
  }

  private coldSnapshot(cwd: string, now: number) {
    if (!this.archiveEvicted) return []
    const table = this.domain.table('archive')
    const projects = this.domain.table('projects')
    return [fingerprint(cwd), 'lesson:' + fingerprint(cwd), 'global'].flatMap(id => {
      const active = new Set(projects.get(id)?.map(row => row.key))
      return (table.get(id) ?? []).filter(item => !active.has(item.key) && bucket(cwd, item.key) === id
        && item.time <= now && now - item.time <= this.maxAgeMs)
    })
      .sort((a, b) => b.time - a.time)
  }

  /** Read linked and local eligibility at the same point after pending mutations. */
  async readTogether(directories: string[], includeArchiveFor?: string) {
    await this.tail
    const now = Date.now()
    return new Map(directories.map(cwd => {
      const rows = this.snapshot(cwd, now)
      if (cwd === includeArchiveFor) rows.push(...this.coldSnapshot(cwd, now))
      return [cwd, rows] as const
    }))
  }

  private snapshot(cwd: string, now: number) {
    const table = this.domain.table('projects')
    return [fingerprint(cwd), 'lesson:' + fingerprint(cwd), 'global'].flatMap(id =>
      trimEntries((table.get(id) ?? []).filter(item => bucket(cwd, item.key) === id
        && item.time <= now && (item.pinned || now - item.time <= this.maxAgeMs)), this.limit))
      .sort((a, b) => b.time - a.time)
  }

  /** Permit explicit repair/removal by key after a clock rollback or capacity reduction. */
  async forManagement(cwd: string, key: string, includeCold = true): Promise<MindMemEntry | undefined> {
    await this.tail
    const id = bucket(cwd, key)
    const now = Date.now()
    const active = this.domain.table('projects').get(id)?.find(
      item => item.key === key && (item.pinned || now - item.time <= this.maxAgeMs),
    )
    if (active || !includeCold) return active
    return this.domain.table('archive').get(id)?.find(
      item => item.key === key && now - item.time <= this.maxAgeMs,
    )
  }

  /** Resolve the vector under the original source key before aliasing a linked lesson. */
  vectorFor(row: MindMemEntry) {
    return row.vector ?? this.domain.table('vectors').get(revision(row))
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
    const index = this.index
    const query = entries.length ? await this.encoder?.encode(task) : undefined
    if (!this.encoder || !entries.length) return prepare(entries, index)(task, query, limit)
    const originals = new WeakMap<T, T>()
    const hydrated = entries.map((item) => {
      if (item.vector) return item
      const stored = this.vectorFor(item)
      if (!stored) return item
      const copy = { ...item, vector: stored }
      originals.set(copy, item)
      return copy
    })
    return prepare(hydrated, index)(task, query, limit).map(row => originals.get(row) ?? row)
  }

  /**
   * Update only the revision seen by the initiating request.
   * @param cwd - Original local directory.
   * @param key - User-addressable memory key.
   * @param previous - Revision seen before selection, absent for new keys.
   * @param value - Replacement with transient quote and write origin, absent for deletion.
   * @param unavailable - Unverifiable revisions excluded from quote deduplication.
   * @param check - Terminal check time for a correction, or a review added to an identical patch.
   * @returns False if a concurrent correction won.
   */
  change(
    cwd: string, key: string, previous: MindMemEntry | undefined, value?: MindMemEntry & { quote: string; manual: boolean },
    unavailable?: ReadonlySet<string>, check?: number | { enrichAt: number },
  ): Promise<boolean> {
    const table = this.domain.table('projects')
    const archiveTable = this.domain.table('archive')
    const id = bucket(cwd, key)
    return this.enqueue(async () => {
      const now = Date.now()
      const entries = table.get(id) ?? []
      const archivedEntries = archiveTable.get(id) ?? []
      const current = entries.find(item => item.key === key && (item.pinned || now - item.time <= this.maxAgeMs))
      const archivedCurrent = !current
        ? archivedEntries.find(item => item.key === key && now - item.time <= this.maxAgeMs)
        : undefined
      const target = current ?? archivedCurrent
      if (value && !value.manual && !canAutoOverwrite(target, value.sourceKind)) {
        return false
      }
      if (previous ? (!target || revision(target) !== revision(previous)) : target !== undefined) {
        return false
      }
      // Feedback changes independently of revision. A later revalidation wins over slow reflection.
      if (typeof check === 'number' && target?.feedback && (target.feedback.lastAttemptAt > check
        || (target.feedback.lastAttemptAt === check && !target.feedback.needsReview))) return false
      if (typeof check === 'object' && (!target || !isPatch(target) || target.feedback?.needsReview
        || (target.feedback && target.feedback.lastAttemptAt > check.enrichAt))) return false
      const rest = entries.filter(item => item.key !== key && (item.pinned || now - item.time <= this.maxAgeMs))
      let nextVector: number[] | undefined
      if (value) {
        const { quote, manual, ...row } = value
        const digest = fingerprint(quote)
        if (!manual && !target && !isPatch(row)) {
          const duplicate = (item: MindMemEntry) => !isPatch(item) && item.digest === digest && !unavailable?.has(revision(item))
          if (rest.some(duplicate) || (this.archiveEvicted && archivedEntries.some(item =>
            item.time <= now && now - item.time <= this.maxAgeMs && duplicate(item)))) return true
        }
        nextVector = await this.encoder?.encode(row.cue + '\n' + quote)
        const pinned = row.pinned ?? current?.pinned
        const next: MindMemEntry = { ...row, manual, digest }
        delete next.vector
        if (typeof check === 'object' && target?.feedback) {
          next.feedback = target.feedback
          if (target.verifiedReplays) next.verifiedReplays = target.verifiedReplays
        }
        if (pinned) next.pinned = true
        else delete next.pinned
        rest.unshift(next)
      }
      return this.publish(id, key, now, rest, Boolean(value), nextVector)
    })
  }

  /** Publish one capacity change, including moves caused by a lower configured limit. */
  private async publish(
    id: string, key: string, now: number, rest: MindMemEntry[], requireKey: boolean, nextVector?: number[],
  ) {
    const entries = this.domain.table('projects').get(id) ?? []
    const archivedEntries = this.domain.table('archive').get(id) ?? []
    const nextRows = rest.length ? trimEntries(rest, this.limit) : []
    if (requireKey && !nextRows.some(item => item.key === key)) return false
    const vecTable = this.domain.table('vectors')
    const nextRev = nextVector && revision(rest[0]!)
    const keptRevs = new Set(nextRows.map(revision))
    let nextArchive = archivedEntries.filter(item => item.key !== key && now - item.time <= this.maxAgeMs)
    if (this.archiveEvicted) {
      const evicted = rest.filter(item =>
        !keptRevs.has(revision(item)) && !item.pinned && now - item.time <= this.maxAgeMs
        && !(isPatch(item) && item.key.startsWith('lesson:rejected-')))
      if (evicted.length) {
        const evictedKeys = new Set(evicted.map(item => item.key))
        nextArchive = [...evicted, ...nextArchive.filter(item => !evictedKeys.has(item.key))]
          .slice(0, MAX_ARCHIVE_PER_BUCKET)
      }
    }
    const archiveRevs = new Set(nextArchive.map(revision))
    const coldChanged = nextArchive.length !== archivedEntries.length
      || nextArchive.some((item, i) => item !== archivedEntries[i])
    const undo = this.domain.table('undo')
    if (coldChanged) await undo.put(id, { active: entries, cold: archivedEntries })
    try {
      if (nextVector && nextRev && !vecTable.get(nextRev)) await vecTable.put(nextRev, nextVector)
      if (coldChanged) await this.replace('archive', id, nextArchive)
      await this.replace('projects', id, nextRows)
      if (coldChanged) await undo.delete(id)
    } catch (error) {
      await this.recover()
      throw error
    }
    this.index = {}
    if (this.cleanupDeferred) await this.sweepVectors()
    else if (vecTable.size) {
      const obsolete = [...entries, ...archivedEntries].map(revision)
        .filter(key => !keptRevs.has(key) && !archiveRevs.has(key) && vecTable.get(key))
      await this.removeVectors(obsolete)
    }
    return true
  }

  /** Serialize a single reuse outcome against the exact version shown to the agent. */
  feedback(cwd: string, seen: MindMemEntry, passed: boolean, time: number, checkedPatch = false): Promise<void> {
    return this.enqueue(async () => {
      const id = bucket(cwd, seen.key)
      const target = revision(seen)
      const active = this.domain.table('projects')
      const live = active.get(id) ?? []
      const table = live.some(row => row.key === seen.key) ? active : this.domain.table('archive')
      const entries = table.get(id) ?? []
      const current = entries.find(row => revision(row) === target)
      if (!current || current.sourceKind !== 'execution' || current.manual !== false) return
      const old = current.feedback
      const feedback = {
        successCount: (old?.successCount ?? 0) + Number(passed),
        failureCount: (old?.failureCount ?? 0) + Number(!passed),
        lastAttemptAt: Math.max(time, old?.lastAttemptAt ?? 0),
        lastVerifiedAt: passed ? Math.max(time, old?.lastVerifiedAt ?? 0) : old?.lastVerifiedAt,
        needsReview: old && old.lastAttemptAt > time ? old.needsReview : !passed,
      }
      const next = { ...current, feedback }
      if (checkedPatch && isPatch(current)) {
        next.verifiedReplays = {
          passed: (current.verifiedReplays?.passed ?? 0) + Number(passed),
          failed: (current.verifiedReplays?.failed ?? 0) + Number(!passed),
        }
      }
      await table.put(id, entries.map(row => row === current ? next : row))
    })
  }

  /**
   * Toggle pin protection for an existing live entry without altering its verified source revision.
   * @param cwd - Original local directory.
   * @param key - User-addressable memory key.
   * @param previous - Revision seen before the command.
   * @param pinned - Whether to protect from TTL expiry and capacity eviction.
   * @returns False if missing or superseded concurrently.
   */
  setPinned(cwd: string, key: string, previous: MindMemEntry, pinned: boolean): Promise<boolean> {
    const table = this.domain.table('projects')
    const id = bucket(cwd, key)
    return this.enqueue(async () => {
      const now = Date.now()
      const entries = table.get(id) ?? []
      const current = entries.find(item => item.key === key && (item.pinned || now - item.time <= this.maxAgeMs))
      if (!current || revision(current) !== revision(previous)) return false
      if (pinned && !current.pinned && entries.filter(item => item.pinned).length >= this.limit) return false
      const next = entries
        .filter(item => item.key === key || item.pinned || now - item.time <= this.maxAgeMs)
        .map((item) => {
          if (item.key !== key) return item
          const copy = { ...item }
          if (pinned) copy.pinned = true
          else delete copy.pinned
          return copy
        })
      return this.publish(id, key, now, next, pinned)
    })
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
    return this.enqueue(async () => {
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
      this.index = {}
    })
  }

  /** Drain accepted writes before releasing the backend. */
  async close(): Promise<void> {
    try {
      await this.tail
    } finally {
      this.index = {}
      try { await this.encoder?.close() } finally { await this.domain.close() }
    }
  }
}

function tier(item: MindMemEntry): number {
  if (item.pinned) return 2
  // Version 1 did not track manual edits. Preserve entries of unknown origin.
  if (item.manual !== false) return 1
  if (isPatch(item) && item.key.startsWith('lesson:rejected-')) return -1
  return 0
}

function trimEntries(rows: MindMemEntry[], limit: number): MindMemEntry[] {
  // A lower configured limit must never silently delete protected records.
  limit = Math.max(limit, rows.filter(item => item.pinned).length)
  if (rows.length <= limit) return rows
  const keep = new Set(
    rows.map((_, i) => i)
      .sort((a, b) => tier(rows[b]!) - tier(rows[a]!) || a - b)
      .slice(0, limit),
  )
  return rows.filter((_, i) => keep.has(i))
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
