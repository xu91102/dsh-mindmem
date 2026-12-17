/** Host-side structural checks for localized edits. The model owns diagnosis and rewriting. */
import { diagnostic, receiptReview, type PatchReview } from './investigation.ts'
import { z } from 'zod'
export { removedBlock, locateBlock } from '../plugins/mindmem/block.ts'

const rules = z.strictObject({
  maxRemoved: z.int().positive(), maxInserted: z.int().positive(), maxChars: z.int().positive().max(4096),
})
const draft = z.strictObject({ first: z.int().positive(), last: z.int().positive(), replacement: z.string() })
const span = draft.omit({ replacement: true })
const advice = {
  format: 'Use exactly first, last and replacement for the edit with integers and one string. Preserve the requested outer response format.',
  window: 'Use actual line numbers from this source window. Discard coordinates from other versions.',
  range: 'Select the smallest changed span. Leave surrounding definitions and unchanged lines outside the edit.',
  size: 'Reduce replacement length. Keep the surrounding original code untouched.',
  unchanged: 'This edit changes nothing. Locate the expression that causes the reported behavior.',
  syntax: 'Check the parser location, delimiters and the join with adjacent lines. layout pairs original or candidate line numbers with leading whitespace (up to 80 characters). Preserve surrounding indentation exactly.',
  policy: 'Use only permitted names and imports. Choose a different implementation.',
  regression: 'The edit ran but failed the regression. Reconsider the failing input and normal cases. Change the logic, not just formatting.',
} as const
export type PatchProblem = keyof typeof advice
const profile = z.string().regex(/^[0-9a-f]{64}$/u).optional()
const omission = z.strictObject({ leading: z.int().nonnegative(), trailing: z.int().nonnegative() })
  .refine(o => o.leading + o.trailing > 0)
type Omission = z.infer<typeof omission>
const receipt = z.discriminatedUnion('verified', [
  z.strictObject({ verified: z.literal(true), removed: profile, check: profile, candidate: profile, omitted: omission.optional(), review: receiptReview.optional() }),
  z.strictObject({ verified: z.literal(false), sameAsLastRejectedFile: z.literal(true).optional(), check: profile, candidate: profile, omitted: omission.optional(), reason: z.enum(Object.keys(advice) as PatchProblem[]), review: receiptReview.optional(), fault: diagnostic.optional() }),
])
const failedExit = '\n[exit code: 1]'

/** Only the trusted host may issue this after an isolated regression passes. */
export function patchVerified(review?: PatchReview, check?: string, candidate?: string, omitted?: Omission, removed?: string) {
  return JSON.stringify(receipt.parse({ verified: true, review, check, candidate, omitted, removed }))
}

/** Emit this only from the trusted checker after rejecting a draft or observing a regression failure. */
export function patchRejection(reason: PatchProblem, review?: PatchReview, fault?: z.infer<typeof diagnostic>, check?: string, candidate?: string, omitted?: Omission, sameAsLastRejectedFile?: true) {
  return JSON.stringify(receipt.parse({ verified: false, reason, review, fault, check, candidate, omitted, sameAsLastRejectedFile })) + failedExit
}

/** Validate both the complete receipt and its terminal status. Older checkers emit no review. */
export function readPatchReceipt(output: string, allowReview = false) {
  const rejected = output.endsWith(failedExit)
  let value: unknown
  try { value = JSON.parse(rejected ? output.slice(0, -failedExit.length) : output) } catch { return }
  const parsed = receipt.safeParse(value).data
  if (!parsed || parsed.verified === rejected || (parsed.candidate && !parsed.check)) return
  if ((parsed.omitted || (parsed.verified && parsed.removed)) && !parsed.candidate) return
  if (!parsed.verified && parsed.sameAsLastRejectedFile && (!parsed.candidate || parsed.reason !== 'regression')) return
  if (parsed.review && !allowReview) return { ...parsed, review: undefined }
  return parsed
}

const lineBreak = /\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/u

/** Follow Python str.splitlines() for both source windows and replacement text. */
export function splitLines(text: string) {
  if (!text) return []
  const parts = text.split(lineBreak)
  if (parts.at(-1) === '') parts.pop()
  return parts
}

/** Reproduce a checker's exact span from the logged proposal and the authenticated outer line counts. */
export function effectiveEdit(input: z.infer<typeof draft>, { leading, trailing }: Omission) {
  const replacement = splitLines(input.replacement)
  if (leading + trailing > replacement.length || leading + trailing > input.last - input.first) return
  const inside = replacement.slice(leading, replacement.length - trailing)
  const text = inside.join('\n') + (inside.at(-1) === '' ? '\n' : '')
  return { first: input.first + leading, last: input.last - trailing, replacement: text }
}

/**
 * Validate the host's numbered source and limits before requesting a draft.
 * @param context - Contiguous original lines with one-based numbers and no line breaks.
 * @param limits - Inclusive replacement limits enforced by the host.
 * @returns Model-facing constraints, a draft check, and targeted feedback for a fresh model attempt.
 */
export function preparePatch(context: readonly (readonly [number, string])[], limits: z.infer<typeof rules>) {
  const bounds = rules.parse(limits)
  const rows = z.array(z.tuple([z.int().positive(), z.string()])).min(1, 'Empty source window').parse(context)
  const first = rows[0]![0]
  const last = rows.at(-1)![0]
  if (rows.some(([n, line], i) => n !== first + i || lineBreak.test(line))) throw new Error('Invalid source window')
  const window = { first, last, ...bounds }
  const instruction = [
    'Plan one minimal edit on the original numbered lines. Prefer changing one expression on one line.',
    'Before returning JSON, check first <= last and last - first + 1 <= maxRemoved. Count replacement lines and characters.',
    'Do not include unchanged surrounding lines or rewrite a whole function when one line suffices.',
    'Treat rejectedEdits as counterexamples, never as successful examples. Diagnose failures against the current source.',
  ].join(' ')
  function preview(input: unknown) {
    const range = span.safeParse(input).data
    if (!range) return { problem: 'format' as const }
    if (range.first < first || range.first > last) return { problem: 'window' as const }
    const maxLast = Math.min(last, range.first + bounds.maxRemoved - 1)
    const removed = range.last - range.first + 1
    const problem: PatchProblem | undefined = range.last > last ? 'window' : removed <= 0 || range.last > maxLast ? 'range' : undefined
    return { ...range, maxLast, ...(removed > 0 ? { removed } : {}), problem }
  }
  function inspect(input: unknown): PatchProblem | undefined {
    const edit = draft.safeParse(input).data
    if (!edit) return 'format'
    const { problem } = preview({ first: edit.first, last: edit.last })
    if (problem) return problem
    const lines = splitLines(edit.replacement)
    if (edit.replacement.length > bounds.maxChars || lines.length > bounds.maxInserted) return 'size'
    const original = rows.slice(edit.first - first, edit.last - first + 1)
    if (original.length === lines.length && original.every(([, text], i) => text === lines[i])) return 'unchanged'
  }
  // Only complete outer lines, including their original indentation, may be removed as redundant context.
  function redundantContext(edit: z.infer<typeof draft>) {
    if (edit.first < first || edit.last > last || edit.first > edit.last) return
    const original = rows.slice(edit.first - first, edit.last - first + 1)
    const replacement = splitLines(edit.replacement)
    const shared = Math.min(original.length, replacement.length)
    let leading = 0
    let trailing = 0
    while (leading < shared && original[leading]![1] === replacement[leading]) leading++
    while (leading + trailing < shared && original.at(-1 - trailing)![1] === replacement.at(-1 - trailing)) trailing++
    if (!leading && !trailing) return
    const omitted = { leading, trailing }
    const smaller = effectiveEdit(edit, omitted)
    if (smaller && !inspect(smaller)) return { first: smaller.first, last: smaller.last, ...omitted }
  }
  // Whitespace is part of a Python edit. Preserve tabs and spaces without exposing additional source.
  function layout(edit: z.infer<typeof draft>) {
    function indent(n: number, text: string) {
      let width = 0
      while (width < 80 && (text[width] === ' ' || text[width] === '\t')) width++
      return [n, text.slice(0, width)] as const
    }
    const original = (n: number) => n >= first && n <= last ? indent(n, rows[n - first]![1]) : undefined
    return {
      before: original(edit.first - 1),
      original: rows.slice(edit.first - first, edit.last - first + 1).map(([n, text]) => indent(n, text)),
      candidate: splitLines(edit.replacement).map((text, i) => indent(edit.first + i, text)),
      after: original(edit.last + 1),
    }
  }
  return {
    window, instruction, inspect, preview,
    resolve(input: unknown): { problem: PatchProblem } | { edit: z.infer<typeof draft>; omitted?: Omission } {
      const edit = draft.safeParse(input).data
      if (!edit) return { problem: 'format' }
      const problem = inspect(edit)
      if (!problem) return { edit }
      if (problem === 'range' || problem === 'size') {
        const context = redundantContext(edit)
        if (context) {
          const omitted = { leading: context.leading, trailing: context.trailing }
          return { edit: effectiveEdit(edit, omitted)!, omitted }
        }
      }
      return { problem }
    },
    retry(input: unknown, reason: PatchProblem) {
      const edit = draft.safeParse(input).data
      const omitUnchanged = edit && (reason === 'range' || reason === 'size') ? redundantContext(edit) : undefined
      return {
        ...(reason === 'syntax' && edit && !inspect(edit) ? { layout: layout(edit) } : {}),
        reason, advice: advice[reason], ...(omitUnchanged ? { omitUnchanged } : {}),
        ...(edit ? {
          ...(edit.first <= edit.last ? { removed: edit.last - edit.first + 1 } : {}),
          inserted: splitLines(edit.replacement).length,
          characters: edit.replacement.length,
          ...(edit.first >= first && edit.first <= last
            ? { maxLast: Math.min(last, edit.first + bounds.maxRemoved - 1) } : {}),
        } : {}),
      }
    },
  }
}
