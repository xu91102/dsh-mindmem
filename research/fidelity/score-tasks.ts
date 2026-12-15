/** Audit complete paired runs without publishing prompts, replies or local paths. */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { casesFor } from './projects.ts'
import { model } from '../v38/live-gateway.ts'

const root = process.argv[2]!
assert(root)
const allArms = ['none', 'pr9', 'pr10', 'default', 'coding', 'noFeedback'] as const
type Arm = typeof allArms[number]
const repeat = existsSync(join(root, 'repeat'))
const arms = allArms.filter(a => repeat ? a !== 'none' && a !== 'pr9' : a !== 'noFeedback')
const seeds = readFileSync(join(root, 'seeds'), 'utf8').trim().split('\n')
assert.equal(seeds.length, repeat ? 1 : 3)
assert.equal(new Set(seeds).size, seeds.length)
const outcome = z.strictObject({
  arm: z.enum(allArms), cycle: z.int().min(1).max(3).optional(), seed: z.string(), historyHash: z.string().regex(/^[a-f0-9]{64}$/u),
  module: z.string(), explicit: z.boolean(), changed: z.boolean(), first: z.boolean(), passed: z.boolean(),
  attempts: z.int().min(1).max(2), repeat: z.boolean(), stale: z.boolean(), elapsed: z.int().nonnegative(),
})
type Row = z.infer<typeof outcome>
const histories = new Map<string, string>()
const paired = new Map<Arm, Row[]>()
const total = (rows: Row[]) => ({
  tasks: rows.length, first: rows.filter(r => r.first).length, passed: rows.filter(r => r.passed).length,
  attempts: rows.reduce((n,r) => n + r.attempts, 0), stale: rows.filter(r => r.stale).length,
  repeatedFailure: rows.filter(r => !r.explicit && r.repeat).length,
})

function audit(arm: Arm) {
  let tokens = 0, cached = 0, calls = 0, actor = 0, evalTokens = 0, consolidation = 0, reflection = 0
  const feedback: { executionEntries: number; successes: number; failures: number }[] = []
  const rows = seeds.flatMap(seed => {
    assert.match(seed, /^[0-9a-f]{32}$/u)
    const prefix = join(root, arm + '-' + seed)
    const meta = JSON.parse(readFileSync(prefix + '.json', 'utf8'))
    const tasks = casesFor(seed)
    const lines = readFileSync(prefix + '.jsonl', 'utf8').trim().split('\n')
    assert.equal(lines.length, tasks.length * (repeat ? 3 : 1))
    const obs = lines.map((line, i) => {
      const row = outcome.parse(JSON.parse(line))
      const task = tasks[i % tasks.length]!
      assert.equal(row.cycle, repeat ? 1 + Math.floor(i / tasks.length) : undefined)
      assert(row.arm === arm && row.seed === seed && row.module === task.module)
      assert(row.explicit === task.explicit && row.changed === (task.before !== task.after))
      assert(row.historyHash === meta.historyHash && meta.arm === arm && meta.seed === seed)
      assert(row.first === (row.attempts === 1) && (!row.first || row.passed))
      assert(!row.stale || (row.changed && !row.first))
      return row
    })
    assert(!histories.has(seed) || histories.get(seed) === meta.historyHash)
    histories.set(seed, meta.historyHash)
    assert.equal(total(obs).attempts, meta.counters.actor)
    const db = new DatabaseSync(prefix + '.sqlite', { readOnly: true })
    try {
      const records = db.prepare('SELECT experiment, cost FROM attempts ORDER BY id').all()
      let used = 0, hit = 0
      for (const [i, record] of records.entries()) {
        assert.equal(record.experiment, String(i + 1))
        assert(typeof record.cost === 'string')
        const c = JSON.parse(record.cost)
        assert(c.model === model && c.input > 0 && c.output > 0)
        used += c.input + c.output
        hit += c.cachedInput ?? 0
      }
      assert.deepEqual({ tokens: used, cached: hit, calls: records.length }, meta.total)
      tokens += used
      cached += hit
      calls += records.length
    } finally { db.close() }
    actor += meta.counters.actor
    consolidation += meta.counters.consolidation
    reflection += meta.counters.reflection
    evalTokens += meta.evaluation.tokens
    if (arm === 'noFeedback') assert(meta.feedback?.successes === 0 && meta.feedback?.failures === 0)
    if (meta.feedback) feedback.push(meta.feedback)
    return obs
  })
  paired.set(arm, rows)
  return {
    ...(repeat ? { cycles: [1, 2, 3].map(i => total(rows.filter(r => r.cycle === i))) } : {}),
    ...total(rows), stableExperience: total(rows.filter(r => !r.changed && !r.explicit)),
    changed: total(rows.filter(r => r.changed)), explicit: total(rows.filter(r => r.explicit)),
    calls, actor, reflection, consolidation, tokens, cached, evalTokens, feedback,
    meanTaskMs: Math.round(rows.reduce((n, r) => n + r.elapsed, 0) / rows.length),
    outcomes: rows.map(r => r.first ? '1' : r.passed ? '2' : '-').join(''),
  }
}

const results = Object.fromEntries(arms.map(arm => [arm, audit(arm)]))
function compare(arm: Arm, key: 'passed' | 'first') {
  const a = paired.get('pr10')!
  const b = paired.get(arm)!
  return { pr10Only: a.filter((row, i) => row[key] && !b[i]![key]).length,
    otherOnly: a.filter((row, i) => !row[key] && b[i]![key]).length }
}
console.log(JSON.stringify({ model, histories: Object.fromEntries(histories), results,
  pairs: Object.fromEntries(arms.filter(a => a !== 'pr10').map(arm =>
    [arm, { first: compare(arm, 'first'), passed: compare(arm, 'passed') }])) }, null, 2))
