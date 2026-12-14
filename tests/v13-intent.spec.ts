import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { requests, shardCount } from '../research/v9/auto.ts'
import { confirmation, sectors } from '../research/v13/requests.ts'

it('keeps ordinary messages and directed requests distinct and balanced across separate domains', () => {
  expect(new Set([...confirmation, ...sectors]).size).toBe(2 * shardCount)
  for (const [i, sector] of sectors.entries()) {
    const baseline = requests(i, confirmation[i])
    const direct = requests(i, sector, true)
    expect(baseline).toHaveLength(6)
    for (const [j, row] of direct.entries()) {
      const ordinary = baseline[j]!
      expect([row.language, row.group]).toEqual([ordinary.language, ordinary.group])
      expect(ordinary.prompt).toContain('or requests to remember')
      expect(row.prompt).toContain(sector)
      expect(row.prompt).toContain(row.group === 'temporary' ? 'limit the instruction' : 'for future sessions')
      expect(row.prompt).not.toContain('or requests to remember')
    }
  }
})

it('publishes distinct sampling seeds for the two follow-ups and the prior extraction panel', () => {
  const report = (file: string) => JSON.parse(readFileSync(new URL('../research/v13/' + file, import.meta.url), 'utf8'))
  const { seeds } = report('intent-summary.json')
  const all = [seeds.ordinary, seeds.direct, report('summary.json').extractionSeed]
  expect(new Set(all).size).toBe(3)
  for (const seed of all) expect(seed).toMatch(/^[a-f0-9]{32}$/u)
})

it('keeps the semantic filter holdout separate from both earlier panels', async () => {
  const { semantic } = await import('../research/v13/requests.ts')
  expect(semantic).toBeDefined()
  const previous = new Set([...confirmation, ...sectors])
  for (const mode of ['ordinary', 'direct'] as const) {
    expect(semantic[mode]).toHaveLength(shardCount)
    for (const [i, sector] of semantic[mode].entries()) {
      expect(previous.has(sector)).toBe(false)
      previous.add(sector)
      const messages = requests(i, sector, mode === 'direct')
      expect(messages).toHaveLength(6)
      expect(messages.every(({ prompt }) => prompt.includes(sector))).toBe(true)
    }
  }
  const seeds = ['intent', 'semantic'].flatMap(name => {
    const report = new URL('../research/v13/' + name + '-summary.json', import.meta.url)
    return Object.values(JSON.parse(readFileSync(report, 'utf8')).seeds)
  })
  expect(new Set(seeds).size).toBe(4)
  for (const seed of seeds) expect(seed).toMatch(/^[a-f0-9]{32}$/u)
})
