/** Single logical corpus, prebuilt lexical index, no SQLite, embedding or generated answer. */
import assert from 'node:assert/strict'
import { prepareRecall } from '../../src/retrieval.ts'

const size = Number(process.argv[2])
assert([10000, 100000, 1000000].includes(size))
const half = size / 2
const rows = Array.from({ length: size }, (_, n) => {
  const i = n % half
  const quote = n < half ? 'Service svc' + i + ' belongs to unit' + i : 'Unit' + i + ' is based in zone' + i % 31
  return { key: '', quote, cue: '', session: String(n) }
})
const start = performance.now()
const rank = prepareRecall(rows)
const indexMs = Math.round(performance.now() - start)
const times = []
let complete = 0
for (let q = 0; q < 100; ++q) {
  const i = (q * 7919 + 1237) % half
  const t = performance.now()
  const hits = rank('Where is svc' + i + '?', undefined, 20)
  times.push(performance.now() - t)
  assert.equal(new Set(hits).size, 20)
  if (hits.includes(rows[i]!) && hits.includes(rows[i + half]!)) complete++
}
times.sort((a, b) => a - b)
console.log(JSON.stringify({ size, complete, queries: times.length, indexMs,
  p50Ms: +times[49]!.toFixed(4), p95Ms: +times[94]!.toFixed(4), peakRssKiB: process.resourceUsage().maxRSS }))
