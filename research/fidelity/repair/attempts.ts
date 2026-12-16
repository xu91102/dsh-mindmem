/** Restore the first failed draft when a transport timeout interrupted a retry before the job was logged. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { arms, digest, projects, trustStudy } from './jobs.ts'
import { compare, grade } from './stats.ts'

const number = z.int().nonnegative()
const cost = z.strictObject({ requests: number, tokens: number, cached: number, unmetered: number })
const gap = z.object({
  trajectory: z.string(), priorJobs: number, stage: z.string(), task: z.string(),
  discardedCalls: number.max(3), restoredExtractions: number, overhead: cost,
  resumedFirst: z.boolean(), resumedPassed: z.boolean(),
})
const record = z.object({
  project: z.string(), trial: number, arm: z.enum(arms), calls: number, tokens: number, cached: number,
  counters: z.object({ actor: number }).catchall(number),
  rows: z.array(z.object({ id: z.string(), phase: z.string(),
    attempts: z.array(z.object({ verdict: z.string() })).min(1).max(2) })),
})

/** A transport failure before a complete draft consumes no edit. A retry starts only after a failed draft. */
export function observedAttempts(resumed: string, discardedCalls: number) {
  grade([resumed])
  number.max(3).parse(discardedCalls)
  return discardedCalls < 2 ? resumed : 'f' + resumed[0]
}

function compile() {
  assert(trustStudy)
  const read = (name: string) => readFileSync(new URL('trust/' + name + '.json', import.meta.url), 'utf8').trim()
  const logs = z.record(z.string(), z.object({
    sha256: z.string(), total: cost, interruptions: z.array(gap),
  })).parse(JSON.parse(read('interruptions')))
  const changes = []
  const tasks = new Map<string, { phase: string; outcome: string }[]>()
  for (const name of ['results', 'corrected']) {
    const contents = read(name)
    const { records } = z.object({ records: z.array(record) }).parse(JSON.parse(contents))
    const meta = logs[name + '.json']!
    assert.equal(meta.sha256, digest(contents))
    const sum = { requests: 0, tokens: 0, cached: 0, unmetered: 0 }
    const gaps = new Map(meta.interruptions.map(item => [item.trajectory, item]))
    assert.equal(gaps.size, meta.interruptions.length)
    for (const r of records) {
      const key = [r.arm, r.project, r.trial].join('-')
      const item = gaps.get(key)
      sum.requests += r.calls
      sum.tokens += r.tokens
      sum.cached += r.cached
      const jobs = r.rows.map(row => ({
        phase: row.phase, outcome: row.attempts.map(a => a.verdict === 'passed' ? 'p' : 'f').join(''),
      }))
      if (item) {
        gaps.delete(key)
        const j = jobs[item.priorJobs]!
        assert.equal(r.rows[item.priorJobs]!.id, item.task)
        assert.equal(j.phase, item.stage)
        assert.equal(j.outcome === 'p', item.resumedFirst)
        assert.equal(j.outcome.endsWith('p'), item.resumedPassed)
        const { overhead } = item
        assert.equal(item.discardedCalls + item.restoredExtractions + overhead.unmetered, overhead.requests)
        for (const k of Object.keys(sum) as (keyof typeof sum)[]) sum[k] += overhead[k]
        if (item.discardedCalls >= 2) {
          assert(name === 'corrected' && r.arm === 'mindmem' && overhead.unmetered === 1)
          assert.equal(Object.values(r.counters).reduce((a, b) => a + b), r.counters.actor)
          const actual = observedAttempts(j.outcome, item.discardedCalls)
          changes.push({ key, task: item.task, stage: j.phase, resumed: j.outcome, actual })
          j.outcome = actual
        }
      }
      if (name === 'corrected' || r.arm === 'default' || r.arm === 'coding') tasks.set(key, jobs)
    }
    assert.equal(gaps.size, 0)
    assert.deepEqual(sum, meta.total)
  }
  const results = Object.fromEntries(arms.map(arm => [arm, [0, 1, 2].map(trial => {
    const groups = projects.map(project => tasks.get([arm, project, trial].join('-'))!.filter(j => j.phase !== 'followup'))
    const all = groups.flat()
    return { ...grade(all.map(j => j.outcome)), repeat: grade(all.filter(j => j.phase === 'repeat').map(j => j.outcome)).first,
      projects: groups.map(group => grade(group.map(j => j.outcome)).first) }
  })]))
  const contrasts = Object.fromEntries(arms.slice(1).map(arm => [arm, compare(results.mindmem!, results[arm]!, projects.length)]))
  return { changes, results, contrasts, stable: contrasts.default!.stable && contrasts.coding!.stable }
}

if (process.argv[1] && import.meta.main) {
  const report = compile()
  if (process.argv[2] === '--verify') {
    assert.deepEqual(JSON.parse(readFileSync(new URL('trust/attempts.json', import.meta.url), 'utf8')), report)
    console.log('Interruption totals and first attempts verified')
  } else console.log(JSON.stringify(report, null, 2))
}
