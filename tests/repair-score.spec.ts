import { expect, it } from 'vitest'
import { projects, schedule } from '../research/fidelity/repair/jobs.ts'
import { grade, compare } from '../research/fidelity/repair/stats.ts'
import { readFileSync } from 'node:fs'

it('uses fresh upstream packages and pairs exactly the same issues across sessions', () => {
  const prior = JSON.parse(readFileSync(new URL('../research/fidelity/oss/sources.json', import.meta.url), 'utf8')) as { repo: string }[]
  expect(projects).toHaveLength(14)
  expect(projects.filter(name => prior.some(p => p.repo.endsWith('/' + name)))).toEqual([])
  for (let trial = 0; trial < 3; trial++) {
    const jobs = projects.flatMap(p => schedule(p, trial))
    expect(jobs).toHaveLength(56)
    expect(jobs.filter(j => j.phase === 'initial')).toHaveLength(21)
    for (const job of jobs) {
      const original = jobs.find(j => j.phase === 'initial' && j.id === job.id)!
      if (job.phase === 'repeat') expect(job.text).toBe(original.text)
      if (job.phase === 'backport') expect(job.version).not.toBe(original.version)
    }
  }
})

it('rejects impossible retries and reports first-pass and final successes separately', () => {
  expect(grade(['p', 'fp', 'ff'])).toEqual({ jobs: 3, first: 1, passed: 2, attempts: 5 })
  for (const row of ['pp', 'x', 'pf', 'fff', '', 'f']) expect(() => grade([row])).toThrow()
})

it('requires a repeat and first-pass lead in each trial, even when every project wins on aggregate', () => {
  const wins = { first: 35, repeat: 18, passed: 40, projects: Array(14).fill(2) }
  const lower = { first: 30, repeat: 16, passed: 38, projects: Array(14).fill(1) }
  const rows = [wins, wins, wins]
  expect(compare(rows, [lower, lower, lower]).stable).toBe(true)
  for (const override of [{ first: 35 }, { repeat: 18 }, { passed: 41 }]) {
    expect(compare(rows, [lower, { ...lower, ...override }, lower]).stable).toBe(false)
  }
  expect(() => compare(rows, [lower])).toThrow()
})

it('separates unseen repair projects and compares full replacement text across raw and JSON representations', async () => {
  const { containsReplacement } = await import('../research/fidelity/repair/stats.ts')
  const replacement = '    if key == "foo":\n        return 2'
  expect(containsReplacement('a hint to return 2', replacement)).toBe(false)
  expect(containsReplacement(JSON.stringify({ replacement }), replacement)).toBe(true)
  expect(containsReplacement('file.py\n' + replacement, replacement)).toBe(true)
  const next = JSON.parse(readFileSync(new URL('../research/fidelity/repair/patches/cases.json', import.meta.url), 'utf8'))
  const names = new Set(next.cases.map((c: { project: string }) => c.project))
  expect(names.size).toBe(16)
  expect(projects.filter(name => names.has(name))).toEqual([])
  expect(new Set(next.cases.map((c: { id: string }) => c.id)).size).toBe(22)
  expect(next.cases.flatMap((c: { targets: unknown[] }) => c.targets)).toHaveLength(38)
})
