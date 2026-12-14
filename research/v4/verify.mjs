/** Recompute macro Recall@20 and complete hits from local source IDs without model calls. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const [dir, flag] = process.argv.slice(2)
assert(dir && (!flag || flag === '--published'), 'Usage: node research/v4/verify.mjs <private-run-directory> [--published]')
const { runs, k } = JSON.parse(readFileSync(new URL('retrieval.json', import.meta.url), 'utf8'))
assert.equal(k, 20)
const gold = new Map()
for (const engine of ['mindmem', 'mem0']) {
  const file = engine + '-retrieval.jsonl'
  const run = runs[engine]
  const seen = new Set()
  let sum = 0
  let complete = 0
  for (const line of readFileSync(join(dir, file), 'utf8').trim().split('\n')) {
    const { id, expected, retrieved } = JSON.parse(line)
    assert.match(id, /^conv[3-9]_q\d+$/u)
    assert(!seen.has(id))
    seen.add(id)
    assert(Array.isArray(expected) && expected.length && new Set(expected).size === expected.length)
    assert(Array.isArray(retrieved) && retrieved.length === k && new Set(retrieved).size === k)
    for (const turn of [...expected, ...retrieved]) assert.match(turn, /^D\d+:\d+$/u)
    if (file === 'mindmem-retrieval.jsonl') gold.set(id, expected)
    if (file === 'mem0-retrieval.jsonl') assert.deepEqual(expected, gold.get(id))
    const hits = expected.filter(turn => retrieved.includes(turn)).length
    sum += hits / expected.length
    if (hits === expected.length) complete++
  }
  const n = seen.size
  assert.equal(n, run.n)
  const recall = 100 * (sum / n)
  if (flag === '--published') {
    assert.equal(run.complete, complete)
    assert(Math.abs(run.recall - recall) < 1e-9)
  }
  console.log(file, recall.toFixed(2) + '%', complete + '/' + n)
}
