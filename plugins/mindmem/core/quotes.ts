/** Shared single-span and dual-span verbatim quotation resolver (zero npm dependencies). */

export interface VerbatimSpan {
  start: number
  length: number
}

export interface VerbatimMatch {
  quote: string
  start: number
  length: number
  spans?: [VerbatimSpan, VerbatimSpan]
}

/**
 * Resolve either one exact substring or two distinct non-overlapping verbatim spans in `sourceText`.
 * Dual spans are ordered chronologically and joined with `' … '`.
 */
export function resolveVerbatimMatch(
  sourceText: string,
  singleQuote: unknown,
  dualQuotes: unknown,
): VerbatimMatch | undefined {
  if (typeof singleQuote === 'string' && singleQuote.length > 0) {
    const pos = sourceText.indexOf(singleQuote)
    if (pos >= 0) return { quote: singleQuote, start: pos, length: singleQuote.length }
    return undefined
  }
  if (!Array.isArray(dualQuotes) || dualQuotes.length !== 2) return undefined
  const [rawA, rawB] = dualQuotes
  if (typeof rawA !== 'string' || typeof rawB !== 'string') return undefined
  const a = rawA.trim()
  const b = rawB.trim()
  if (!a || !b || a === b) return undefined
  const posA = sourceText.indexOf(a)
  const posB = sourceText.indexOf(b)
  if (posA < 0 || posB < 0) return undefined
  const first = posA <= posB ? { text: a, start: posA } : { text: b, start: posB }
  const second = posA <= posB ? { text: b, start: posB } : { text: a, start: posA }
  if (first.start + first.text.length > second.start) return undefined
  return {
    quote: `${first.text} … ${second.text}`,
    start: first.start,
    length: (second.start + second.text.length) - first.start,
    spans: [
      { start: first.start, length: first.text.length },
      { start: second.start, length: second.text.length },
    ],
  }
}
