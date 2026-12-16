/** Host-side structural checks for localized edits. The model owns diagnosis and rewriting. */
import { reviewSchema, type PatchReview } from './investigation.ts'
import { z } from 'zod'

const rules = z.strictObject({
  maxRemoved: z.int().positive(), maxInserted: z.int().positive(), maxChars: z.int().positive().max(4096),
})
const draft = z.strictObject({ first: z.int().positive(), last: z.int().positive(), replacement: z.string() })
const advice = {
  format: 'Return exactly first, last and replacement as JSON. Use integers and one string.',
  window: 'Use actual line numbers from this source window. Discard coordinates from other versions.',
  range: 'Select the smallest changed span. Leave surrounding definitions and unchanged lines outside the edit.',
  size: 'Reduce replacement length. Keep the surrounding original code untouched.',
  unchanged: 'This edit changes nothing. Locate the expression that causes the reported behavior.',
  syntax: 'Check indentation, delimiters and how the replacement joins the adjacent original lines.',
  policy: 'Use only permitted names and imports. Choose a different implementation.',
  regression: 'The edit ran but failed the regression. Reconsider the failing input and normal cases. Change the logic, not just formatting.',
} as const
export type PatchProblem = keyof typeof advice
const receipt = z.discriminatedUnion('verified', [
  z.strictObject({ verified: z.literal(true), review: reviewSchema.optional() }),
  z.strictObject({ verified: z.literal(false), reason: z.enum(Object.keys(advice) as PatchProblem[]), review: reviewSchema.optional() }),
])
const failedExit = '\n[exit code: 1]'

/** Only the trusted host may issue this after an isolated regression passes. */
export function patchVerified(review?: PatchReview) {
  return JSON.stringify(receipt.parse({ verified: true, review }))
}

/** Emit this only from the trusted checker after rejecting a draft or observing a regression failure. */
export function patchRejection(reason: PatchProblem, review?: PatchReview) {
  return JSON.stringify(receipt.parse({ verified: false, reason, review })) + failedExit
}

/** Validate both the complete receipt and its terminal status. Older checkers emit no review. */
export function readPatchReceipt(output: string, allowReview = false) {
  const rejected = output.endsWith(failedExit)
  let value: unknown
  try { value = JSON.parse(rejected ? output.slice(0, -failedExit.length) : output) } catch { return }
  const parsed = receipt.safeParse(value).data
  if (!parsed || parsed.verified === rejected) return
  if (parsed.review && !allowReview) return parsed.verified ? { verified: true as const, review: undefined } : undefined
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
  function inspect(input: unknown): PatchProblem | undefined {
    const edit = draft.safeParse(input).data
    if (!edit) return 'format'
    if (edit.first < first || edit.last > last) return 'window'
    if (edit.last < edit.first || edit.last - edit.first >= bounds.maxRemoved) return 'range'
    const lines = splitLines(edit.replacement)
    if (edit.replacement.length > bounds.maxChars || lines.length > bounds.maxInserted) return 'size'
    const original = rows.slice(edit.first - first, edit.last - first + 1)
    if (original.length === lines.length && original.every(([, text], i) => text === lines[i])) return 'unchanged'
  }
  return {
    window, instruction, inspect,
    retry(input: unknown, reason: PatchProblem) {
      const edit = draft.safeParse(input).data
      return {
        reason, advice: advice[reason],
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
