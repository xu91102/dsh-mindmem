import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { timelines } from '../research/v9/tasks.ts'
import { panelNames } from '../research/v10/panel.ts'
import { assertStudySeeds } from '../research/v9/io.ts'

it('keeps all V12 project questions and reverse lookup cities separate from previous panels', () => {
  const seed = '28'.repeat(16)
  const names = new Set<string>()
  const offices = new Set<string>()
  const questions = new Set<string>()
  for (const study of ['v10', 'v11', 'v12'] as const) {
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
  expect(names.size).toBe(900)
  expect(offices.size).toBe(150)
  expect(questions.size).toBe(900)
})

it('pins V12 questions and extraction to the two published seeds', () => {
  const v11 = JSON.parse(readFileSync(new URL('../research/v11/summary.json', import.meta.url), 'utf8'))
  const v12 = JSON.parse(readFileSync(new URL('../research/v12/summary.json', import.meta.url), 'utf8'))
  expect(() => assertStudySeeds('v12', v12.seed, v12.extractionSeed)).not.toThrow()
  expect(() => assertStudySeeds('v12', v11.seed, v12.extractionSeed)).toThrow(/question seed/u)
  expect(() => assertStudySeeds('v12', v12.seed, v11.extractionSeed)).toThrow(/extraction seed/u)
})
