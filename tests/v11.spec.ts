import { expect, it } from 'vitest'
import { timelines } from '../research/v9/tasks.ts'
import { panelNames } from '../research/v10/panel.ts'

it('reserves a separate set of names, reverse lookup locations and prompts for the next histories', () => {
  const seed = 'ab'.repeat(16)
  const original = timelines(seed, panelNames(seed))
  const fresh = timelines(seed, panelNames(seed, 'v11'))
  const prompts = [...original, ...fresh].flatMap(h => h.questions.map(q => q.question))
  expect(new Set(prompts).size).toBe(600)
  for (const row of fresh) {
    expect(row.entries).toHaveLength(36)
    expect(row.entries.every(r => !r.quote.includes('undefined'))).toBe(true)
    expect(new Set(row.entries.map(r => r.quote)).size).toBe(36)
  }
})

it('rejects earlier study seeds in either part of a V11 result', async () => {
  const { readFileSync } = await import('node:fs')
  const { assertStudySeeds } = await import('../research/v9/io.ts')
  const v10 = JSON.parse(readFileSync(new URL('../research/v10/summary.json', import.meta.url), 'utf8'))
  const v11 = JSON.parse(readFileSync(new URL('../research/v11/summary.json', import.meta.url), 'utf8'))
  expect(() => assertStudySeeds('v11', v11.seed, v11.extractionSeed)).not.toThrow()
  expect(() => assertStudySeeds('v11', v10.seed, v11.extractionSeed)).toThrow(/question seed/u)
  expect(() => assertStudySeeds('v11', v11.seed, v10.extractionSeed)).toThrow(/extraction seed/u)
})
