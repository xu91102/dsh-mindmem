/** Recompute macro Recall@20 and complete hits from the archived source IDs without model calls. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8')
const { runs, k } = JSON.parse(read('retrieval.json'))
assert.equal(k, 20)
const gold = new Map()
for (const [file, n] of [['mindmem-retrieval.jsonl', 193], ['mem0-retrieval.jsonl', 193], ['mindmem-dev.jsonl', 68]]) {
  const run = runs[file]
  const seen = new Set()
  let sum = 0
  let complete = 0
  for (const line of read(file).trim().split('\n')) {
    const { id, expected, retrieved } = JSON.parse(line)
    assert.match(id, run.split === 'dev' ? /^conv[0-2]_q\d+$/u : /^conv[3-9]_q\d+$/u)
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
  assert.equal(seen.size, n)
  assert.equal(run.n, n)
  assert.equal(run.complete, complete)
  const recall = 100 * (sum / n)
  assert(Math.abs(run.recall - recall) < 1e-9)
  console.log(file, recall.toFixed(2) + '%', complete + '/' + n)
}
