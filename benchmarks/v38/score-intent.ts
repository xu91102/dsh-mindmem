/** Score fresh ordinary messages separately from user-directed requests. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { model } from './live-gateway.ts'
import { extraction, round } from './results.ts'

const root = process.argv[2]
assert(root && process.argv.length === 3, 'Usage: node benchmarks/v38/score-intent.ts RUN')
const { seeds } = JSON.parse(readFileSync(new URL('./summary.json', import.meta.url), 'utf8'))
assert.notEqual(seeds.ordinary, seeds.direct)
const comparator = process.env.MEM0_FAIR_INSTRUCTIONS === 'yes' ? 'mem0-fair' : 'mem0'
const seen = new Set<string>()
function check(mode: 'ordinary' | 'direct') {
  const dir = join(root!, mode)
  assert.equal(readFileSync(join(dir, 'seed-auto'), 'utf8').trim(), seeds[mode])
  return extraction(dir, seen, comparator)
}
const ordinary = check('ordinary')
const direct = check('direct')
function pooled(arm: 'mindmem' | 'mem0') {
  const a = ordinary[arm]
  const b = direct[arm]
  const totalDS = a.totalDS + b.totalDS
  const calls = a.calls + b.calls
  const durableTotal = 2 * (ordinary.perGroup + direct.perGroup)
  const tempTotal = ordinary.perGroup + direct.perGroup
  const temporaryWrites = a.temporaryWrites + b.temporaryWrites
  return {
    correct: a.correct + b.correct,
    durable: a.durable + b.durable, directed: b.durable,
    durableHitRate: (a.durable + b.durable) / durableTotal,
    temporaryWrites,
    temporarySkipRate: (tempTotal - temporaryWrites) / tempTotal,
    calls, totalDS, meanDS: round(totalDS / (ordinary.total + direct.total)), perCall: calls ? round(totalDS / calls) : null,
    cacheReportedCalls: a.cacheReportedCalls + b.cacheReportedCalls,
    cachedTokens: a.cachedTokens + b.cachedTokens,
  }
}
const combined = { mindmem: pooled('mindmem'), mem0: pooled('mem0') }
console.log(JSON.stringify({ seeds, model, mem0: '3.3.1', comparator, ordinary, direct, combined }, null, 2))
