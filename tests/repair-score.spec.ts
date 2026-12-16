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

it('holds out recovery packages and measures recurrence only for comparable failed edits', async () => {
  const { recoveryStats } = await import('../research/fidelity/repair/stats.ts')
  const load = (path: string) => JSON.parse(readFileSync(new URL('../research/fidelity/repair/' + path + 'cases.json', import.meta.url), 'utf8')).cases as
    { id: string; project: string; targets: unknown[] }[]
  const cases = load('recovery/')
  const names = new Set(cases.map(c => c.project))
  const previous = JSON.parse(readFileSync(new URL('../research/fidelity/oss/sources.json', import.meta.url), 'utf8')) as { repo: string }[]
  expect(names.size).toBe(16)
  expect([...projects, ...load('patches/').map(c => c.project), ...previous.map(p => p.repo.split('/').at(-1)!)]
    .filter(name => names.has(name))).toEqual([])
  expect(new Set(cases.map(c => c.id)).size).toBe(21)
  expect(cases.flatMap(c => c.targets)).toHaveLength(39)
  const fail = { edit: 'a', verdict: 'regression failed' }
  const pass = { edit: 'b', verdict: 'passed' }
  const bad = { edit: null, verdict: 'invalid edit' }
  expect(recoveryStats([
    { id: 'a', phase: 'initial', attempts: [fail, fail] }, { id: 'a', phase: 'repeat', attempts: [fail, pass] },
    { id: 'b', phase: 'initial', attempts: [bad, pass] }, { id: 'b', phase: 'repeat', attempts: [pass] },
    { id: 'c', phase: 'initial', attempts: [fail, fail] }, { id: 'c', phase: 'repeat', attempts: [pass] },
  ])).toEqual({ firstFailures: 4, rescued: 2, unresolved: 2, repeatFirstAfterLoss: 1, comparable: 2, sameFailedEdit: 1 })
})

it('keeps only empty memory for paired cold calls, separating a write acknowledgement from actual evidence', async () => {
  const { coldInput } = await import('../research/fidelity/repair/jobs.ts')
  const receipt = 'DSH project memory update scheduled for successful turn completion. This does not edit project files.'
  expect(coldInput(receipt)).toBe('')
  expect(coldInput('')).toBe('')
  expect(() => coldInput('prior lesson\n' + receipt)).toThrow()
  expect(() => coldInput('unexpected code')).toThrow()
})

it('charges a non-stop actor response to exactly its own failed attempt', async () => {
  const { checkInterruptedActor } = await import('../research/fidelity/repair/stats.ts')
  const pass = { edit: 'a', verdict: 'passed' }
  const invalid = { edit: null, verdict: 'invalid edit' }
  checkInterruptedActor([pass, pass, invalid, pass], 1, 2)
  for (const index of [0, 1, 3, 4]) {
    expect(() => checkInterruptedActor([pass, pass, invalid, pass], 1, index)).toThrow()
  }
  expect(() => checkInterruptedActor([pass, { edit: 'a', verdict: 'invalid edit' }], 1, 1)).toThrow()
})

it('holds out all context projects and enforces the information budget', async () => {
  const { contextStats } = await import('../research/fidelity/repair/stats.ts')
  const load = (path: string) => JSON.parse(readFileSync(new URL('../research/fidelity/repair/' + path + '/cases.json', import.meta.url), 'utf8')).cases as
    { id: string; project: string; targets: unknown[] }[]
  const cohort = load('context')
  const names = new Set(cohort.map(c => c.project))
  const previous = JSON.parse(readFileSync(new URL('../research/fidelity/oss/sources.json', import.meta.url), 'utf8')) as { repo: string }[]
  expect(names.size).toBe(16)
  expect([...projects, ...[...load('patches'), ...load('recovery')].map(c => c.project),
    ...previous.map(p => p.repo.split('/').at(-1)!)].filter(p => names.has(p))).toEqual([])
  expect(new Set(cohort.map(c => c.id)).size).toBe(21)
  expect(cohort.flatMap(c => c.targets)).toHaveLength(36)
  const first = { reads: 1, review: true, observed: true }
  const next = { reads: 0, review: false, observed: false }
  expect(contextStats([[first, next], [first]])).toEqual({ expanded: 2, readings: 2, analyzed: 2, observedRetries: 1 })
  expect(() => contextStats([[{ ...first, reads: 3 }]])).toThrow()
})

it('isolates review retention and preserves the measured failure even for an invalid draft', async () => {
  const { retainFailures, withObservation } = await import('../research/fidelity/repair/jobs.ts')
  expect(retainFailures('previous', 'context')).toBe(true)
  expect(retainFailures('mindmem', 'context')).toBe(true)
  expect(retainFailures('previous', 'recovery')).toBe(false)
  expect(retainFailures('mindmem', 'recovery')).toBe(true)
  expect(retainFailures('mindmem', 'patches')).toBe(false)
  const initial = { exception: 'ValueError' as const }
  const invalid = { verdict: 'invalid edit', patch: null }
  const valid = { ...invalid, review: { basis: { stage: 'original', ...initial } } }
  expect(withObservation([invalid, valid], initial)).toEqual([{ ...invalid, initial }, valid])
  expect(withObservation([valid], initial)).toEqual([valid])
  expect(withObservation([invalid], undefined)).toEqual([invalid])
})

it('isolates the trust study from earlier packages and enables the same failure capture in both controls', async () => {
  const { retainFailures } = await import('../research/fidelity/repair/jobs.ts')
  const load = (path: string) => JSON.parse(readFileSync(new URL('../research/fidelity/repair/' + path + 'cases.json', import.meta.url), 'utf8')).cases as
    { id: string; project: string; targets: unknown[] }[]
  const cases = load('trust/')
  const names = new Set(cases.map(c => c.project))
  const previous = JSON.parse(readFileSync(new URL('../research/fidelity/oss/sources.json', import.meta.url), 'utf8')) as { repo: string }[]
  expect(names.size).toBe(18)
  expect([...['', 'patches/', 'recovery/', 'context/'].flatMap(load).map(c => c.project),
    ...previous.map(p => p.repo.split('/').at(-1)!)].filter(p => names.has(p))).toEqual([])
  expect(new Set(cases.map(c => c.id)).size).toBe(21)
  expect(cases.flatMap(c => c.targets)).toHaveLength(35)
  for (const arm of ['mindmem', 'previous']) expect(retainFailures(arm, 'trust')).toBe(true)
})

it('preserves the lost first failure when a timeout occurs during the second draft', async () => {
  const { observedAttempts } = await import('../research/fidelity/repair/attempts.ts')
  expect(observedAttempts('p', 1)).toBe('p')
  expect(observedAttempts('p', 2)).toBe('fp')
  expect(observedAttempts('fp', 3)).toBe('ff')
  expect(observedAttempts('ff', 3)).toBe('ff')
  expect(() => observedAttempts('p', 4)).toThrow()
})

it('keeps the path study separate from every earlier project cohort and preserves both failure controls', async () => {
  const { retainFailures } = await import('../research/fidelity/repair/jobs.ts')
  const base = '../research/fidelity/'
  type Case = { project: string; targets: unknown[] }
  const load = (path: string) => JSON.parse(readFileSync(new URL(base + 'repair/' + path + 'cases.json', import.meta.url), 'utf8')).cases as Case[]
  const prior = JSON.parse(readFileSync(new URL(base + 'oss/sources.json', import.meta.url), 'utf8')) as { repo: string }[]
  const earlier = ['', 'patches/', 'recovery/', 'context/', 'trust/'].flatMap(p => load(p).map(c => c.project))
  const cases = load('path/')
  const names = new Set(cases.map(c => c.project))
  expect(names.size).toBe(15)
  expect([...earlier, ...prior.map(p => p.repo.split('/').at(-1)!)].filter(p => names.has(p))).toEqual([])
  expect(cases.flatMap(c => c.targets)).toHaveLength(29)
  expect(['mindmem', 'previous', 'coding', 'default'].map(a => retainFailures(a, 'path'))).toEqual([true, true, false, false])
})

it('distinguishes prior execution from a skipped replacement in the visible failure tail', async () => {
  const { transitions } = await import('../research/fidelity/repair/transitions.ts')
  const lines = [...Array(22).fill(7), 27, 29]
  const edit = { first: 28, last: 28, inserted: 1, reached: true }
  expect(transitions({ lines, edit, truncated: true })?.evidence).toEqual({
    replacementEvents: [], seenOnlyBeforeTail: true,
    gaps: [{ fromEvent: 22, toEvent: 23 }, { fromEvent: 23, toEvent: 24 }],
  })
  const after = { lines: [27, 28, 30, 33, 31], edit: { ...edit, inserted: 3 }, truncated: false }
  expect(transitions(after)?.evidence).toEqual({
    replacementEvents: [2, 3], seenOnlyBeforeTail: false,
    gaps: [{ fromEvent: 2, toEvent: 3 }, { fromEvent: 3, toEvent: 4 }],
  })
  expect(transitions()).toBeUndefined()
})
