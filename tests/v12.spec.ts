import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { timelines } from '../research/v9/tasks.ts'
import { panelNames } from '../research/v10/panel.ts'
import { assertStudySeeds } from '../research/v9/io.ts'

it('keeps all V13 project questions and reverse lookup cities separate from previous panels', () => {
  const seed = '28'.repeat(16)
  const names = new Set<string>()
  const offices = new Set<string>()
  const questions = new Set<string>()
  for (const study of ['v10', 'v11', 'v12', 'v13'] as const) {
    const actors = panelNames(seed, study)
    for (let i = 0; i < 50; i++) {
      const data = actors(i)
      for (const name of data.names) names.add(name)
      offices.add(data.offices[3]!)
    }
    for (const h of timelines(seed, actors)) {
      expect(h.entries.every(e => !e.quote.includes('undefined'))).toBe(true)
      for (const q of h.questions) questions.add(q.question)
    }
  }
  expect(names.size).toBe(1200)
  expect(offices.size).toBe(200)
  expect(questions.size).toBe(1200)
})

it.each([['v11', 'v12'], ['v12', 'v13']] as const)('rejects mixing %s and %s seeds', (previous, study) => {
  function summary(version: string) {
    return JSON.parse(readFileSync(new URL('../research/' + version + '/summary.json', import.meta.url), 'utf8'))
  }
  const prior = summary(previous)
  const current = summary(study)
  expect(() => assertStudySeeds(study, current.seed, current.extractionSeed)).not.toThrow()
  expect(() => assertStudySeeds(study, prior.seed, current.extractionSeed)).toThrow(/question seed/u)
  expect(() => assertStudySeeds(study, current.seed, prior.extractionSeed)).toThrow(/extraction seed/u)
})
