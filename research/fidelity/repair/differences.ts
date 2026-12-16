/** Exploratory paired retries on private context-study logs. Never rewrite a scored attempt. */
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { reviewSchema } from '../../../src/investigation.ts'
import { metered } from '../compare.ts'
import { arms, contextActor, contextStudy, digest, edit, evaluate, evaluation, inspect, planFor, problem, projects, schedule, source } from './jobs.ts'

const [run, target, correctedControl] = process.argv.slice(2)
assert(run && target && contextStudy && process.env.MINDMEM_REPAIR_LIVE === 'yes')
const root = dirname(realpathSync(run))
const row = z.object({
  id: z.string(), phase: z.string(), input: z.string(), recall: z.string(),
  probe: z.object({ memory: z.string().max(8000) }),
  attempts: z.array(evaluation.extend({ patch: edit.nullable(), review: reviewSchema.optional() })).min(1).max(2),
  investigation: z.object({ expansions: z.array(z.object({ ids: z.array(z.int()), digest: z.string() })) }),
})
const tasks = []
for (const trial of [0, 1, 2]) for (const project of projects) for (const arm of arms) {
  const folder = arm === 'previous' && correctedControl ? correctedControl : run
  const path = join(folder, [arm, project, trial].join('-'), 'rows.jsonl')
  const rows = readFileSync(path, 'utf8').trim().split('\n')
  const jobs = schedule(project, trial)
  assert.equal(rows.length, jobs.length)
  for (const [i, job] of jobs.entries()) {
    const item = row.parse(JSON.parse(rows[i]!))
    assert(item.id === job.id && item.phase === job.phase)
    const first = item.attempts[0]!
    const pair = first.fault?.comparison
    if (pair?.actual.type !== 'str' || pair.expected.type !== 'str') continue
    assert(first.verdict === 'regression failed' && item.attempts.length === 2)
    const { context } = source(root, job)
    const memory = item.probe.memory
    assert(item.input === digest(JSON.stringify([job.text, context])) && digest(memory) === item.recall)
    const plan = planFor(context)
    const correction = plan.retry(first.patch, problem(plan, first.patch, first.verdict))
    const { inquiry } = inspect(root, job)
    const selection = item.investigation.expansions[1]!
    const expanded = inquiry.expand({ read: selection.ids })
    assert.equal(digest(JSON.stringify(expanded)), selection.digest)
    const observed = evaluate(root, job, first.patch, true)
    assert(observed.fault?.comparison)
    const baseline = structuredClone(observed)
    delete baseline.fault!.comparison!.firstDifference
    assert.deepEqual(baseline, { verdict: first.verdict, fault: first.fault })
    const shared = { task: job.text, context, constraints: { window: plan.window, instruction: plan.instruction, correction }, memory }
    const messages = (detailed: boolean) => {
      const fault = detailed ? observed.fault : first.fault
      const attempts = [{ patch: first.patch, verdict: first.verdict, fault, review: first.review }]
      const input = { ...shared, attempts, basis: { stage: 'rejected', ...fault }, expanded }
      return [{ role: 'system' as const, content: contextActor + ' ' + inquiry.analysisInstruction },
        { role: 'user' as const, content: JSON.stringify(input) }]
    }
    tasks.push({ trial, project, arm, job, messages, available: !!observed.fault.comparison.firstDifference })
  }
}

mkdirSync(target, { mode: 0o700 })
const meter = metered(join(target, 'calls.sqlite'))
const responses = new Map<string, string>()
try {
  for (const [index, { trial, project, arm, job, messages, available }] of tasks.entries()) {
    for (const detailed of index % 2 ? [true, false] : [false, true]) {
      const prompt = messages(detailed)
      const request = digest(JSON.stringify([trial, prompt]))
      const shared = responses.has(request)
      if (!shared) responses.set(request, (await meter.send(prompt, 1024, undefined, true)).content)
      const answer = responses.get(request)!
      let draft: unknown
      try { draft = JSON.parse(answer) } catch { draft = null }
      const parsed = z.object({ hypothesis: z.unknown().optional() }).passthrough().safeParse(draft)
      const { hypothesis: _, ...proposal } = parsed.data ?? {}
      const patch = edit.safeParse(proposal).data ?? null
      const { verdict } = evaluate(root, job, patch)
      const row = { project, trial, arm, id: job.id, phase: job.phase, available, detailed, request, shared, patch, verdict }
      appendFileSync(join(target, 'retries.jsonl'), JSON.stringify(row) + '\n', { mode: 0o600 })
    }
  }
  meter.check()
  console.log(tasks.length, 'pairs', responses.size, 'requests')
} finally { meter.close() }
