import { expect, it } from 'vitest'
import { panel, scenario, variants } from './fixtures/scenarios.ts'
import { optedOut } from '../plugins/mindmem/intent.ts'

it('withholds both answer values from the tasks and keeps temporary substitutions available to the selector', () => {
  expect(new Set(panel.map(row => row.id)).size).toBe(16)
  for (const row of panel) for (const variant of variants) {
    const { prompt } = scenario(row, variant)
    expect(prompt).not.toContain(row.value)
    expect(prompt).not.toContain(row.replacement)
    expect(optedOut(prompt)).toBe(false)
  }
})
