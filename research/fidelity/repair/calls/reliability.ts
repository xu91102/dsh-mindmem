/** Post-study diagnostic. Measure a single synthesis call per existing input, without an actor or an accuracy score. */
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { openGateway, model } from '../../../v38/live-gateway.ts'
import { generalize } from '../../../../plugins/mindmem/transfer.ts'
import { sensitive } from '../../../../plugins/mindmem/sensitive.ts'
import { privateInput, declinesMemory } from '../../../../src/intake.ts'
import { callStudy, digest, projects, schedule } from '../jobs.ts'
import { priorCases } from './prior.ts'

const priors = process.env.MINDMEM_TRANSFER_INPUTS
const root = process.argv[2]!
assert(callStudy && root && priors && process.env.MINDMEM_REPAIR_LIVE === 'yes')
const version = digest(readFileSync(new URL('../../../../plugins/mindmem/transfer.ts', import.meta.url), 'utf8'))
mkdirSync(root, { mode: 0o700 })
const gateway = openGateway(join(root, 'calls.sqlite'))
const jobs = [0, 1, 2].flatMap(trial => {
  const cases = priorCases(priors, trial)
  return projects.flatMap(p => schedule(p, trial).filter(j => j.phase === 'initial').map(job => ({ trial, cases, job })))
})
assert.equal(jobs.length, 51)
async function run({ job, trial, cases }: typeof jobs[number]) {
  const key = { trial, id: job.id }
  let result = 'invalid'
  let tokens: number | undefined
  const hint = await generalize(job.text, cases, async (system, input) => {
    let reply
    try {
      reply = await gateway.send(trial + '/' + job.id, 'select',
        [{ role: 'system', content: system }, { role: 'user', content: input }], 1024, AbortSignal.timeout(10000), true)
    } catch {
      result = 'interrupted'
      return
    }
    tokens = reply.cost.input + reply.cost.output
    try {
      const response = JSON.parse(reply.content)
      if (response?.decision === 'skip' && Object.keys(response).length === 1) result = 'skip'
      return response
    } catch { return }
  }, text => !sensitive(text) && !privateInput(text) && !declinesMemory(text))
  return { ...key, result: hint ? 'cited' : result, tokens }
}
const rows: Awaited<ReturnType<typeof run>>[] = []
try {
  for (let i = 0; i < jobs.length; i += 4) rows.push(...await Promise.all(jobs.slice(i, i + 4).map(run)))
} finally { gateway.close() }
const totals = Object.fromEntries(['cited', 'skip', 'invalid', 'interrupted'].map(k => [k, rows.filter(r => r.result === k).length]))
console.log(JSON.stringify({ version, model, totals, rows }, null, 2))
