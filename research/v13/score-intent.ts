/** Score fresh ordinary messages separately from user-directed requests. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { model } from '../live-gateway.ts'
import { studyReport } from './requests.ts'
import { extraction, round } from '../v9/results.ts'

const [root, study = 'intent'] = process.argv.slice(2)
assert(root)
const { seeds } = JSON.parse(readFileSync(studyReport(study), 'utf8'))
const showCorrect = ['v15', 'v16', 'v17', 'v18', 'v19', 'v20', 'v21', 'v22', 'v23', 'v24', 'v25', 'v26', 'v27', 'v28', 'v29', 'v30', 'v31', 'v32', 'v33', 'v34', 'v35', 'v38'].includes(study)
const totals = study === 'v14' || showCorrect
const seen = new Set<string>()
function check(mode: 'ordinary' | 'direct') {
  const dir = join(root!, mode)
  const seed = readFileSync(join(dir, 'seed-auto'), 'utf8').trim()
  assert.equal(seed, seeds[mode])
  for (let i = 0; i < 5; ++i) {
    const { drafts } = JSON.parse(readFileSync(join(dir, 'auto-' + i, 'panel.json'), 'utf8'))
    for (const text of drafts.flat()) {
      assert(!seen.has(text.trim()), 'Repeated draft across panels')
      seen.add(text.trim())
    }
  }
  return extraction(dir, true, totals)
}
assert.notEqual(seeds.ordinary, seeds.direct)
const ordinary = check('ordinary')
const direct = check('direct')
function pooled(arm: 'mindmem' | 'mem0') {
  const a = ordinary[arm]
  const b = direct[arm]
  assert(a.totalDS !== undefined && b.totalDS !== undefined)
  const totalDS = a.totalDS + b.totalDS
  const calls = a.calls + b.calls
  return {
    ...(showCorrect ? { correct: a.correct + b.correct } : {}),
    durable: a.durable + b.durable, directed: b.durable, temporaryWrites: a.temporaryWrites + b.temporaryWrites,
    calls, totalDS, meanDS: round(totalDS / (ordinary.total + direct.total)), perCall: calls ? round(totalDS / calls) : null,
  }
}
const combined = totals ? { mindmem: pooled('mindmem'), mem0: pooled('mem0') } : undefined
console.log(JSON.stringify({ seeds, model, mem0: '3.3.1', ordinary, direct, combined }, null, 2))
