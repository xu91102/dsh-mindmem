/** Deterministic in-memory ranker workload. No session reads, embedding server or model. */
import assert from 'node:assert/strict'
import { prepareRecall } from '../src/retrieval.ts'

const size = 100000
const count = 100
const half = size / 2
const rows = Array.from({ length: size }, (_, index) => {
  const i = index % half
  const quote = index < half ? 'Service svc' + i + ' belongs to team' + i : 'Team' + i + ' deploys in region' + (i % 31)
  return { key: 'entry' + index, cue: quote, session: 'session' + index, quote }
})
const begin = performance.now()
const rank = prepareRecall(rows)
const indexMs = Math.round(performance.now() - begin)
const times = []
let complete = 0
for (let q = 0; q < count; q++) {
  const i = (q * 7919 + 1237) % half
  const start = performance.now()
  const selected = rank('Where does svc' + i + ' deploy?', undefined, 20)
  times.push(performance.now() - start)
  assert.equal(new Set(selected).size, 20)
  if (selected.includes(rows[i]!) && selected.includes(rows[i + half]!)) complete++
}
times.sort((a, b) => a - b)
console.log(JSON.stringify({ size, count, complete, indexMs, medianMs: Math.round(times[49]!), p95Ms: Math.round(times[94]!),
  maxRssKiB: process.resourceUsage().maxRSS, node: process.version, platform: process.platform, arch: process.arch }))
