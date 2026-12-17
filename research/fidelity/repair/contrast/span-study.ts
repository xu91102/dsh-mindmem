/** Replay unchanged-context suggestions on every archived invalid first attempt. No scores are changed. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { splitLines } from '../../../../src/repair.ts'
import { arms, contrastStudy, digest, edit, evaluate, planFor, schedule, source, type Edit } from '../jobs.ts'

assert(contrastStudy)
const root = process.argv[2]
assert(root, 'Supply the private archive root with the upstream releases, Python environment and five raw runs')
const hash = z.string().regex(/^[0-9a-f]{64}$/u)
const identity = z.object({ arm: z.enum(arms), trial: z.int(), project: z.string() })
const row = z.object({
  id: z.string(), phase: z.string().default('initial'), input: hash,
  attempts: z.array(z.object({ verdict: z.string(), edit: hash.nullable() })).min(1),
})
const raw = row.extend({ attempts: z.array(z.object({ verdict: z.string(), patch: edit.nullable() })).min(1) })
const apply = (lines: string[], offset: number, patch: Edit) => [
  ...lines.slice(0, patch.first - offset), ...splitLines(patch.replacement), ...lines.slice(patch.last - offset + 1),
]
const studies = [
  ['results', 'live', 708], ['retention-results', 'retain', 177], ['followup-results', 'final', 177],
  ['transfer-results', 'transfer', 264], ['transfer-followup', 'cross-current/transfer', 66],
] as const
const verified = new Map<string, string>()
const results = []
for (const [file, folder, total] of studies) {
  const published = JSON.parse(readFileSync(new URL(file + '.json', import.meta.url), 'utf8'))
  const records = z.array(z.union([identity.extend({ rows: z.array(row) }), identity.and(row)])).parse(published.records)
  const seen = new Set<string>()
  const groups = new Map<string, { jobs: number; invalid: number; range: number; equivalent: number; passed: number }>()
  for (const record of records) {
    const { arm, project, trial } = record
    if (file === 'transfer-followup' && arm !== 'mindmem') continue
    const counts = groups.get(arm) ?? { jobs: 0, invalid: 0, range: 0, equivalent: 0, passed: 0 }
    groups.set(arm, counts)
    const path = join(root, folder, [arm, project, trial].join('-'), 'rows.jsonl')
    const details = readFileSync(path, 'utf8').trim().split('\n').map(line => raw.parse(JSON.parse(line)))
    for (const item of 'rows' in record ? record.rows : [record]) {
      const key = [arm, project, trial, item.id, item.phase].join('/')
      assert(!seen.has(key))
      seen.add(key)
      const [actual, duplicate] = details.filter(r => r.id === item.id && r.phase === item.phase)
      assert(actual && !duplicate && actual.input === item.input)
      const entry = actual.attempts[0]!
      const patch = entry.patch
      assert.equal(patch && digest(JSON.stringify(patch)), item.attempts[0]!.edit)
      assert.equal(entry.verdict, item.attempts[0]!.verdict)
      counts.jobs++
      if (entry.verdict !== 'invalid edit') continue
      counts.invalid++
      const job = schedule(project, trial).find(j => j.id === item.id && j.phase === item.phase)!
      const { context } = source(root, job)
      assert.equal(digest(JSON.stringify([job.text, context])), item.input)
      const plan = planFor(context)
      const issue = plan.inspect(patch)
      assert(issue)
      if (issue === 'range') counts.range++
      const hint = plan.retry(patch, issue).omitUnchanged
      const resolved = plan.resolve(patch)
      if (!patch || !hint) {
        assert.deepEqual(resolved, { problem: issue })
        continue
      }
      const lines = splitLines(patch.replacement)
      const remaining = lines.slice(hint.leading, lines.length - hint.trailing)
      const candidate = { first: hint.first, last: hint.last, replacement: remaining.join('\n') + (remaining.at(-1) === '' ? '\n' : '') }
      assert.deepEqual(resolved, { edit: candidate, omitted: { leading: hint.leading, trailing: hint.trailing } })
      assert.equal(plan.inspect(candidate), undefined)
      const original = context.map(pair => pair[1])
      assert.deepEqual(apply(original, plan.window.first, candidate), apply(original, plan.window.first, patch))
      counts.equivalent++
      const id = digest(JSON.stringify([job.id, job.version, candidate]))
      if (!verified.has(id)) verified.set(id, evaluate(root, job, candidate).verdict)
      if (verified.get(id) === 'passed') counts.passed++
    }
  }
  assert.equal(seen.size, total)
  results.push({ file, groups: Object.fromEntries(groups) })
}
console.log(JSON.stringify({ results, uniqueProposals: verified.size }, null, 2))
