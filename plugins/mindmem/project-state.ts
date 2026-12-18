/** SQLite adapter for the shared state projector. No model prose or host transcripts are persisted here. */
import type { DatabaseSync } from 'node:sqlite'
import { warn } from './core/diagnostics.ts'
import { resolveVerbatimMatch } from './core/quotes.ts'
import { groundUpdates, isDimension, projectState, type DevDimension, type Slot } from './core/state.ts'
import { safe } from './llm.ts'
import { hash, noteRevision, validKey, validText, type Note } from './store.ts'

type Outcome = 'success' | 'failure'
interface Reference { key: string; revision: string }
type Target = Reference | { key?: undefined; revision?: undefined }
export type Report = Target & { outcome: Outcome; evidence: string }
export interface StateUpdate extends Reference {
  dimension: DevDimension
  links: string[]
  expectedState: string | null
}
export type Feedback = Target & { outcome: Outcome; proof: string }

export const revisionOf = (project: string, note: Note) => hash(JSON.stringify([project, noteRevision(note)]))
const digest = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/u.test(v)
const outcome = (v: unknown): v is Outcome => v === 'success' || v === 'failure'
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const links = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.length <= 5 && v.every(digest)

/** An outcome refers either to a recalled revision or to a new rule in this call. */
export function parseReport(value: unknown): Report | undefined {
  if (!record(value)) return
  const { key, revision, outcome: result, evidence } = value
  if (!outcome(result) || typeof evidence !== 'string' || !evidence.trim() || Buffer.byteLength(evidence) > 8192 || !safe(evidence)) return
  if (Object.keys(value).length === 2) return { outcome: result, evidence }
  if (Object.keys(value).length !== 4 || typeof key !== 'string' || !validKey(key) || !digest(revision)) return
  return { key, revision, outcome: result, evidence }
}

/** The model can reject a report, but cannot assign success, replace the key or supply its own evidence. */
export function feedbackFor(report: Report | undefined, choice: unknown): Feedback | undefined {
  if (!report || !record(choice) || choice.key !== report.key) return
  const match = resolveVerbatimMatch(report.evidence, choice.quote, undefined)
  if (!match || !validText(match.quote) || !safe(match.quote)) return
  const feedback = { outcome: report.outcome, proof: hash(match.quote) }
  return report.key ? { ...feedback, key: report.key, revision: report.revision } : feedback
}

// The note revision alone does not change when a different client reorganizes its state.
const lookupState = 'SELECT dimension, links, outcome, proof FROM note_state WHERE project = ? AND key = ? AND revision = ?'
const stateVersion = (row: Record<string, unknown> | undefined) => row ? hash(JSON.stringify(row)) : null

export function clientStates(db: DatabaseSync, project: string, notes: Note[]) {
  const versions = new Map<string, string>()
  const feedback = new Map<string, { source: 'host'; outcome: Outcome }>()
  const lookup = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='note_state'").get()
    ? db.prepare(lookupState) : undefined
  const observations = notes.map(note => {
    const { key, time, quote: cue } = note
    const revision = revisionOf(project, note)
    const row = lookup?.get(project, key, revision)
    const base = { key, time, cue, revision, dimension: 'project.conventions' as const }
    if (!row) return base
    versions.set(key, stateVersion(row)!)
    if (outcome(row.outcome) && digest(row.proof)) feedback.set(key, { source: 'host', outcome: row.outcome })
    if (row.dimension === null && row.links === null) return base
    if (isDimension(row.dimension) && typeof row.links === 'string' && row.links.length <= 512) {
      let ids: unknown
      try { ids = JSON.parse(row.links) }
      catch (error) { warn('project state', error); return base }
      if (links(ids) && ids.includes(revision)) return { ...base, synthesis: { dimension: row.dimension, cue, links: ids } }
    }
    warn('project state', { code: 'INVALID_DATA' })
    return base
  })
  return { slots: projectState(observations), feedback, versions }
}

/** Bind each model-selected group to exact source revisions before leaving the prompt snapshot. */
export function stateUpdates(
  project: string, notes: Note[], versions: ReadonlyMap<string, string>, raw: unknown,
): StateUpdate[] {
  if (!Array.isArray(raw) || raw.length > 8) return []
  const revisions = new Map(notes.map(note => [note.key, revisionOf(project, note)]))
  const proposed: Omit<Slot, 'time'>[] = []
  for (const item of raw) {
    if (!record(item) || typeof item.key !== 'string' || !isDimension(item.dimension)
      || !Array.isArray(item.sources) || item.sources.length > 5 || !item.sources.every(key => typeof key === 'string')) return []
    const anchor = notes.find(note => note.key === item.key)
    if (!anchor) return []
    proposed.push({ key: anchor.key, dimension: item.dimension, sources: item.sources, cue: anchor.quote })
  }
  const grounded = groundUpdates(notes, proposed, validText)
  return (grounded ?? []).map(({ key, dimension, sources }) => ({
    key, dimension, revision: revisions.get(key)!, links: sources.map(k => revisions.get(k)!),
    expectedState: versions.get(key) ?? null,
  }))
}

/** Called inside the note transaction. Old readers ignore this auxiliary table. */
export function saveState(
  db: DatabaseSync, project: string, live: Note[], updates: StateUpdate[], feedback?: Feedback,
): number {
  const revisions = new Map(live.map(note => [note.key, revisionOf(project, note)]))
  const valid = new Set(revisions.values())
  const accepted = updates.filter(item => item && isDimension(item.dimension) && item.revision === revisions.get(item.key)
    && links(item.links) && item.links.includes(item.revision) && item.links.every(link => valid.has(link)))
  const report = feedback?.key && digest(feedback.proof) && outcome(feedback.outcome) && feedback.revision === revisions.get(feedback.key)
    ? feedback : undefined
  if (!accepted.length && !report) return 0
  db.exec(`CREATE TABLE IF NOT EXISTS note_state (
    project TEXT, key TEXT, revision TEXT NOT NULL, dimension TEXT, links TEXT, outcome TEXT, proof TEXT,
    PRIMARY KEY(project, key)) STRICT`)
  const ensure = db.prepare(`INSERT INTO note_state(project,key,revision) VALUES (?,?,?)
    ON CONFLICT(project,key) DO UPDATE SET revision=excluded.revision, dimension=NULL, links=NULL, outcome=NULL, proof=NULL
    WHERE revision != excluded.revision`)
  const lookup = db.prepare(lookupState)
  let changes = 0
  for (const item of accepted) {
    if (item.expectedState !== stateVersion(lookup.get(project, item.key, item.revision))) continue
    changes++
    ensure.run(project, item.key, item.revision)
    db.prepare('UPDATE note_state SET dimension=?, links=? WHERE project=? AND key=?')
      .run(item.dimension, JSON.stringify(item.links), project, item.key)
  }
  if (report) {
    ensure.run(project, report.key, report.revision)
    db.prepare('UPDATE note_state SET outcome=?, proof=? WHERE project=? AND key=?')
      .run(report.outcome, report.proof, project, report.key)
  }
  return changes + Number(!!report)
}
