/** Project-disjoint trial inputs derived only from earlier public, checked repair outcomes. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { reviewSchema } from '../../../../src/investigation.ts'
import { conditionStudy, contrastStudy, digest, projects, witnessStudy } from '../jobs.ts'
import { failedCheck, type RepairCase } from '../../../../plugins/mindmem/transfer.ts'

const manifest = z.object({ records: z.array(z.object({
  arm: z.string(), project: z.string(), trial: z.number(), rows: z.array(z.object({
    id: z.string(), attempts: z.array(z.object({ edit: z.string().nullable(), verdict: z.string(),
      context: z.object({ evidence: z.string() }) })),
  })),
})) })

// The source menu is fixed from issue descriptions before scoring. Both Mem0 variants see the same cases.
function sources(project: string, origins: string[]) {
  const links = z.object({ projects: z.record(z.string(), z.array(z.string()).length(4)) }).parse(
    JSON.parse(readFileSync(new URL('../witness/links.json', import.meta.url), 'utf8')))
  assert.deepEqual(Object.keys(links.projects).sort(), [...projects].sort())
  assert(origins.every(name => !projects.includes(name)))
  const names = links.projects[project]!
  assert(new Set(names).size === 4 && names.every(name => origins.includes(name)))
  return names
}

/** The original reliability diagnostic has a shared source set. A target-specific study must name its target. */
export function priorCases(folder: string, trial: number, project?: string) {
  if (witnessStudy) assert(project && projects.includes(project), 'Missing transfer target')
  const report = witnessStudy ? '../observed/results.json' : '../path/results.json'
  const { records } = manifest.parse(JSON.parse(readFileSync(new URL(report, import.meta.url), 'utf8')))
  const rows: RepairCase[] = []
  const origins = records.filter(r => r.arm === 'mindmem' && r.trial === trial)
  assert.equal(origins.length, witnessStudy ? 50 : 15)
  const selected = witnessStudy && project ? sources(project, origins.map(o => o.project)).map(name => origins.find(o => o.project === name)!) : origins
  for (const origin of selected) {
    assert(!projects.includes(origin.project))
    const file = join(folder, 'mindmem-' + origin.project + '-' + trial, 'rows.jsonl')
    const raw = JSON.parse(readFileSync(file, 'utf8').split('\n')[0]!)
    const row = origin.rows[0]!
    assert(raw.id === row.id && raw.phase === 'initial' && raw.attempts.length === row.attempts.length)
    for (const [i, a] of row.attempts.entries()) {
      if (a.verdict !== 'passed' && a.verdict !== 'regression failed') continue
      const { patch, fault, review } = raw.attempts[i]
      if (!review) continue
      const { basis, hypothesis } = reviewSchema.parse(review)
      assert.equal(digest(JSON.stringify(patch)), a.edit)
      const assessment = witnessStudy ? raw.investigation.expansions[i].assessment : undefined
      const observed = witnessStudy ? { stage: i && raw.attempts[i - 1].fault ? 'rejected' : 'original',
        ...(i && raw.attempts[i - 1].fault || raw.investigation.initial) } : { stage: basis.stage, ...review.basis }
      assert.deepEqual(review.basis, observed)
      assert.equal(digest(JSON.stringify({ basis: observed, fault, review, assessment })), a.context.evidence)
      rows.push({ ...(conditionStudy ? { baseline: row.id } : {}), ref: a.context.evidence, passed: a.verdict === 'passed', exception: contrastStudy && fault ? fault.exception : basis.exception,
        ...(witnessStudy ? { failedCheck: a.verdict === 'passed'
          ? failedCheck(basis, basis.stage === 'original' ? 'original' : 'priorRejection') : failedCheck(fault, 'candidate') } : {}),
        wrongAssumption: hypothesis.wrongAssumption, appliesWhen: hypothesis.appliesWhen })
    }
  }
  if (!witnessStudy) assert(rows.some(r => r.passed) && rows.some(r => !r.passed))
  return rows
}
