/** Descriptive check after scoring. Calculate the best possible sign test with the observed cold starts fixed. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { signTest } from '../../oss/stats.ts'
import { arms, contrastStudy, projects, schedule } from '../jobs.ts'

assert(contrastStudy)
const source = process.argv[2] ?? new URL('./results.json', import.meta.url)
const report = z.object({
  projects: z.array(z.string()),
  records: z.array(z.object({
    arm: z.enum(arms), project: z.string(), trial: z.int(),
    rows: z.array(z.object({
      input: z.string(), id: z.string(), phase: z.string(), chars: z.int().nonnegative(),
      attempts: z.array(z.object({ verdict: z.string(), edit: z.string().nullable() })).min(1),
    })),
  })).length(projects.length * 3 * arms.length),
}).parse(JSON.parse(readFileSync(source, 'utf8')))
assert.deepEqual(report.projects, projects)
const room = new Map(arms.map(arm => [arm, projects.map(() => 0)]))
for (const [index, project] of projects.entries()) {
  for (const trial of [0, 1, 2]) {
    const series = report.records.filter(x => x.project === project && x.trial === trial)
    const jobs = schedule(project, trial)
    assert.equal(new Set(series.map(s => s.arm)).size, arms.length)
    for (const { rows, arm } of series) {
      assert.equal(rows.length, jobs.length)
      assert.equal(rows[0]!.chars, 0)
      assert.deepEqual(rows[0]!.attempts, series[0]!.rows[0]!.attempts)
      for (const [i, row] of rows.entries()) {
        assert.equal(row.id, jobs[i]!.id)
        assert.equal(row.phase, jobs[i]!.phase)
        assert.equal(row.input, series[0]!.rows[i]!.input)
        if (i && row.attempts[0]!.verdict !== 'passed') {
          const counts = room.get(arm)!
          counts[index] = counts[index]! + 1
        }
      }
    }
  }
}
for (const [arm, counts] of room) {
  const maximum = signTest(counts)
  console.log(arm, { missedWarm: counts.reduce((a, b) => a + b, 0),
    maxWins: maximum.wins, minimumTwoSidedP: maximum.p, canReachThreshold: maximum.p < .025 })
}
