/** Shared, local-only source coordinates for previously verified edits. */
import { createHash } from 'node:crypto'

type Range = { first: number; last: number }
type Window = readonly (readonly [number, string])[]

/** Fingerprint the exact original lines, including whitespace, without recording source in memory. */
export function removedBlock(lines: Window, { first, last }: Range) {
  const start = lines.findIndex(([n]) => n === first)
  if (start < 0 || last < first || last - first >= lines.length - start) return
  const block = lines.slice(start, start + last - first + 1)
  if (!block.every(([n], i) => n === first + i)) return
  return createHash('sha256').update(JSON.stringify(block.map(([, text]) => text))).digest('hex')
}

/** Find a unique textual match in a bounded, approved window. This establishes no semantic equivalence. */
export function locateBlock(lines: Window, prior: Range, removed: string) {
  const size = prior.last - prior.first + 1
  if (size < 1 || size > lines.length) return
  let found
  for (const [first] of lines) {
    const current = { first, last: first + size - 1 }
    if (removedBlock(lines, current) !== removed) continue
    if (found) return
    found = current
  }
  return found
}
