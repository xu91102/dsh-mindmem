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

it('uses distinct V14 domains and seeds with the same paired extraction protocol', async () => {
  const { semantic } = await import('../research/v13/requests.ts')
  const { v14 } = await import('../research/v14/requests.ts')
  const previous = new Set([...confirmation, ...sectors, ...semantic.ordinary, ...semantic.direct])
  const all = ['v13/intent-summary', 'v13/semantic-summary', 'v14/summary'].flatMap(file => {
    const path = new URL('../research/' + file + '.json', import.meta.url)
    return Object.values(JSON.parse(readFileSync(path, 'utf8')).seeds)
  })
  expect(new Set(all).size).toBe(6)
  for (const seed of all) expect(seed).toMatch(/^[a-f0-9]{32}$/u)
  for (const mode of ['ordinary', 'direct'] as const) {
    expect(v14[mode]).toHaveLength(shardCount)
    for (const [i, sector] of v14[mode].entries()) {
      expect(previous.has(sector)).toBe(false)
      previous.add(sector)
      const batches = requests(i, sector, mode === 'direct')
      expect(batches).toHaveLength(6)
      expect(batches.every(b => b.prompt.includes(sector))).toBe(true)
    }
  }
})

it('reserves independent V15–V35 and V38 domains and seeds with the original bilingual prompts', async () => {
  const { semantic, studyReport } = await import('../research/v13/requests.ts')
  const { v14 } = await import('../research/v14/requests.ts')
  const { v15 } = await import('../research/v15/requests.ts')
  const { v16 } = await import('../research/v16/requests.ts')
  const { v17 } = await import('../research/v17/requests.ts')
  const { v18 } = await import('../research/v18/requests.ts')
  const { v19 } = await import('../research/v19/requests.ts')
  const { v20 } = await import('../research/v20/requests.ts')
  const { v21 } = await import('../research/v21/requests.ts')
  const { v22 } = await import('../research/v22/requests.ts')
  const { v23 } = await import('../research/v23/requests.ts')
  const { v24 } = await import('../research/v24/requests.ts')
  const { v25 } = await import('../research/v25/requests.ts')
  const { v26 } = await import('../research/v26/requests.ts')
  const { v27 } = await import('../research/v27/requests.ts')
  const { v28 } = await import('../research/v28/requests.ts')
  const { v29 } = await import('../research/v29/requests.ts')
  const { v30 } = await import('../research/v30/requests.ts')
  const { v31 } = await import('../research/v31/requests.ts')
  const { v32 } = await import('../research/v32/requests.ts')
  const { v33 } = await import('../research/v33/requests.ts')
  const { v34 } = await import('../research/v34/requests.ts')
  const { v35 } = await import('../research/v35/requests.ts')
  const { v38 } = await import('../research/v38/requests.ts')
  const domains = new Set([...confirmation, ...sectors, ...semantic.ordinary, ...semantic.direct, ...v14.ordinary, ...v14.direct])
  const seeds = new Set<string>()
  for (const name of ['intent', 'semantic', 'v14', 'v15', 'v16', 'v17', 'v18', 'v19', 'v20', 'v21', 'v22', 'v23', 'v24', 'v25', 'v26', 'v27', 'v28', 'v29', 'v30', 'v31', 'v32', 'v33', 'v34', 'v35', 'v38']) {
    const { seeds: values } = JSON.parse(readFileSync(studyReport(name), 'utf8'))
    for (const mode of ['ordinary', 'direct'] as const) {
      expect(values[mode]).toMatch(/^[a-f0-9]{32}$/u)
      expect(seeds.has(values[mode])).toBe(false)
      seeds.add(values[mode])
    }
  }
  for (const version of [v15, v16, v17, v18, v19, v20, v21, v22, v23, v24, v25, v26, v27, v28, v29, v30, v31, v32, v33, v34, v35, v38]) for (const mode of ['ordinary', 'direct'] as const) {
    expect(version[mode]).toHaveLength(shardCount)
    for (const [i, sector] of version[mode].entries()) {
      expect(domains.has(sector)).toBe(false)
      domains.add(sector)
      const prompts = requests(i, sector, mode === 'direct')
      expect(prompts.map(row => row.prompt.replace(sector, v14[mode][i]!)))
        .toEqual(requests(i, v14[mode][i], mode === 'direct').map(row => row.prompt))
    }
  }
  expect(() => studyReport('../v15')).toThrow()
})

it.each(['v17', 'v18', 'v19', 'v20', 'v21', 'v22', 'v23', 'v24', 'v25', 'v26', 'v27', 'v28', 'v29', 'v30', 'v31', 'v32', 'v33', 'v34', 'v35', 'v38'])('only accepts the exact %s study name', async name => {
  const { studyReport } = await import('../research/v13/requests.ts')
  expect(() => studyReport(name + '/..')).toThrow()
  expect(studyReport(name)).toEqual(new URL('../research/' + name + '/summary.json', import.meta.url))
})

it('pairs V38 outcomes by message and counts any temporary record as an error', async () => {
  const { outcome } = await import('../research/v38/paired.ts')
  const row = { id: 'alpha', group: 'constant', inputSHA256: 'a'.repeat(64), scoped: true, records: 1 }
  const miss = { ...row, scoped: false, records: 0 }
  expect(outcome(row, row)).toBe('both')
  expect(outcome(row, miss)).toBe('mindmemOnly')
  expect(outcome(miss, row)).toBe('mem0Only')
  expect(outcome(miss, miss)).toBe('neither')
  const skip = { ...miss, group: 'temporary' }
  expect(outcome(skip, { ...skip, records: 1 })).toBe('mindmemOnly')
  for (const other of [{ id: 'beta' }, { inputSHA256: 'b'.repeat(64) }, { group: 'implicit' }]) {
    expect(() => outcome(row, { ...row, ...other })).toThrow()
  }
})
