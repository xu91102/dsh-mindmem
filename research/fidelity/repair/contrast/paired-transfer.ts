/** Verify the held controls and show complete pairs across both public transfer reports. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { arms } from '../jobs.ts'
import { grade } from '../stats.ts'

const trial = z.object({
  project: z.string(), id: z.string(), input: z.string(), trial: z.int(), arm: z.enum(arms), interrupted: z.int().nonnegative(),
  attempts: z.array(z.object({ verdict: z.string() })), chars: z.int().nonnegative(),
}).passthrough()
const group = z.array(trial).length(264)
type Row = z.infer<typeof trial>
const load = (path: string) => group.parse(JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')).records)
const original = load('transfer-results.json')
const revision = load('transfer-followup.json')
const key = (r: Row) => [r.project, r.id, r.trial].join('/')
const used = new Set<string>()
const interruptions = new Set<string>()
for (const [i, r] of original.entries()) {
  const other = revision[i]!
  assert.equal(r.arm, other.arm)
  assert.equal(key(r), key(other))
  assert.equal(r.input, other.input)
  if (r.arm !== 'mindmem') assert.deepEqual(r, other)
  const id = key(r) + '/' + r.arm
  assert(!used.has(id))
  used.add(id)
  if (r.interrupted || other.interrupted) interruptions.add(key(r))
}
assert.equal(new Set(original.map(key)).size, 66)
const describe = (rows: Row[]) => {
  const clean = rows.filter(r => !interruptions.has(key(r)))
  return grade(clean.map(r => r.attempts.map(a => a.verdict === 'passed' ? 'p' : 'f').join('')))
}
console.log('Unchanged controls', original.filter(r => r.arm !== 'mindmem').length)
for (const arm of arms) console.log(arm, describe(original.filter(r => r.arm === arm)))
console.log('follow-up', describe(revision.filter(r => r.arm === 'mindmem')))
