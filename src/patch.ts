/** Local edit evidence from host-designated regression tools. No patch text in the index. */
import { z } from 'zod'
import { privateInput } from './intake.ts'
import type { Evidence } from './reasoner.ts'
import type { PatchProblem } from './repair.ts'
import type { PostTurnCandidate, TurnTrace } from './post-turn.ts'
import { fingerprint, sensitive, type MindMemEntry } from './state.ts'

const edit = z.strictObject({
  file: z.string().min(1).max(512),
  patch: z.strictObject({
    first: z.int().positive(), last: z.int().positive(), replacement: z.string().max(4096),
  }),
})
export type HistoricalPatch = z.infer<typeof edit>

/** Parse only the designated tool's bounded relative-file edit, including decoded privacy checks. */
export function parsePatch(raw: string): HistoricalPatch | undefined {
  let value: unknown
  try { value = JSON.parse(raw) } catch { return }
  const result = edit.safeParse(value)
  if (!result.success) return
  const { file, patch } = result.data
  if (file.trim() !== file || /[\\:\x00-\x1f]/u.test(file) || file.split('/').some(x => !x || x === '.' || x === '..')
    || patch.last < patch.first || [file, patch.replacement].some(x => sensitive(x) || privateInput(x))) return
  return result.data
}

export type RejectedEdit = HistoricalPatch & { reason: PatchProblem }

const prefix = (task: string, rejected = false) => (rejected ? 'lesson:rejected-' : 'lesson:patch-') + fingerprint(task).slice(0, 24) + '-'

function namesPath(task: string, path: string) {
  for (let at = task.indexOf(path); at >= 0; at = task.indexOf(path, at + 1)) {
    const before = task[at - 1] ?? ''
    const after = task.slice(at + path.length, at + path.length + 2)
    if (!/[\w./\\-]/u.test(before) && !/^(?:[\w/\\-]|\.\w)/u.test(after)) return true
  }
  return false
}

/** A checker may run different regressions for two requests with identical arguments. */
export function matchesRequest(task: string, key: string) {
  return key.startsWith(prefix(task))
}

export function positiveKey(key: string) {
  return key.replace('lesson:rejected-', 'lesson:patch-')
}

/** Match a reverified negative record for the identical request, tool, edit and input digest. */
export function counterexamples(rows: Evidence[]) {
  return new Set(rows.filter(row => row.rejectedEdits).map(row => positiveKey(row.key)))
}

/** The same rejection can appear as both a failed replay and a retained counterexample. */
function knownFailures(row: MindMemEntry, disputed?: Set<string>) {
  return Math.max(row.verifiedReplays?.failed ?? 0, Number(!!disputed?.has(row.key)))
}

/**
 * Report only what the checker measured. The actor decides relevance from current source.
 * A successful replay supports the edit, never the model's theory about the failure.
 */
export function calibrate(task: string, row: Evidence, disputed?: Set<string>): Evidence {
  if (!row.historicalPatch && !row.rejectedEdits) return row
  const { patchReview, ...entry } = row
  const sameVersion = !row.staleFiles?.length
  const sameRequest = row.key.startsWith(prefix(task, !!row.rejectedEdits))
  const failures = row.rejectedEdits ? 1 : knownFailures(row, disputed)
  const passed = row.verifiedReplays?.passed ?? 0
  const passes = row.historicalPatch ? 1 + passed : 0
  if (entry.feedback && (entry.feedback.successCount !== passed || entry.feedback.failureCount !== failures)) {
    delete entry.feedback
  }
  const review = sameRequest && sameVersion ? patchReview : undefined
  return {
    ...entry,
    patchSupport: {
      sameRequest, sameVersion, passes, failures,
      observation: review?.basis,
      tentativeCause: failures === 0 ? review?.hypothesis.cause : undefined,
      tentativeCondition: failures === 0 ? review?.hypothesis.appliesWhen : undefined,
    },
  }
}

/** Rank exact requests and explicitly named files first. Only the actor decides applicability. */
export function shortlist<T extends MindMemEntry & { historicalPatch?: HistoricalPatch; rejectedEdits?: RejectedEdit[]; staleFiles?: string[] }>(
  task: string, rows: T[], limit: number, disputed?: Set<string>,
) {
  const exact = prefix(task)
  const rank = (row: T) => row.rejectedEdits ? 4 : Number(row.key.startsWith(exact)) * 5
    + Number(namesPath(task, row.historicalPatch!.file)) * 2 + Number(!row.staleFiles?.length)
  const verified = rows.filter(row => row.historicalPatch && !row.feedback?.needsReview)
  const rejected = rows.filter(row => row.rejectedEdits && !row.staleFiles?.length && row.key.startsWith(prefix(task, true))
    && !verified.some(pass => pass.key.startsWith(exact) && !pass.staleFiles?.length
      && pass.historicalPatch?.file === row.rejectedEdits![0]!.file))
  const replays = (row: T) => disputed && !row.staleFiles?.length
    ? (row.verifiedReplays?.passed ?? 0) - knownFailures(row, disputed) : 0
  return verified.concat(rejected)
    .sort((a, b) => rank(b) - rank(a) || replays(b) - replays(a) || b.time - a.time).slice(0, limit)
}

/** Bind the final success or first eligible rejected draft to the original input and assistant source. */
export async function patchCandidate(trace: TurnTrace): Promise<(PostTurnCandidate & { reviewed: boolean }) | undefined> {
  const final = trace.tools.findLast(t => t.name && trace.verifiedPatchTools?.includes(t.name))
  const assistant = trace.assistant
  if (!assistant || !final || final.sensitive || final.seq >= assistant.seq) return
  const rejected = !!(trace.learnPatchFailures && final.rejection)
  if (!rejected && (!final.confirmed || final.isError)) return
  const calls = new Map(trace.tools.filter(t => t.edit).map(t => [t.seq, t]))
  const result = rejected
    ? trace.tools.find(t => t.rejection && t.callSeq !== undefined && calls.has(t.callSeq))
    : final
  if (result?.callSeq === undefined || result.sensitive) return
  const call = calls.get(result.callSeq)
  if (!call?.edit || call.sensitive) return
  const file = (await call.files)?.find(ref => ref.path === call.edit!.file)
  if (!file) return
  const anchors = [call, result]
  // Keep the first counterexample. A later interpretation must refer to the very next check on the same input.
  if (rejected && final.diagnosedRetry && final.callSeq !== undefined) {
    const retry = calls.get(final.callSeq)
    const next = trace.tools.find(t => t.seq > result.seq && t.name && trace.verifiedPatchTools?.includes(t.name))
    if (retry && retry === next && retry.edit?.file === file.path
      && (await retry.files)?.some(ref => ref.path === file.path && ref.digest === file.digest)) {
      anchors.push(retry, final)
    }
  }
  const quote = assistant.text.trim().slice(0, 500).trimEnd()
  const key = prefix(trace.userPrompt, rejected) + fingerprint(call.digest + file.digest).slice(0, 32)
  return {
    decision: 'store', reviewed: !!anchors.at(-1)?.reviewed,
    fact: {
      key, kind: 'lesson', slot: 'project.pitfalls', sourceKind: 'execution',
      cue: file.path, quote, fileRefs: [file],
      evidence: anchors.map(({ seq, time, type, digest }) => ({ seq, time, type, digest })),
    },
    seq: assistant.seq, time: assistant.time, start: assistant.text.indexOf(quote), length: quote.length,
  }
}
