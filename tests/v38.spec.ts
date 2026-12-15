import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { panel, requests, shardCount } from '../research/v38/auto.ts'
import { openGateway, model } from '../research/v38/live-gateway.ts'
import { ledger } from '../research/v38/results.ts'
import { v38 } from '../research/v38/requests.ts'

const { seeds, combined } = JSON.parse(readFileSync(new URL('../research/v38/summary.json', import.meta.url), 'utf8'))

it('publishes separate seeds and hit counts for the two extraction panels', () => {
  expect(seeds.ordinary).toMatch(/^[a-f0-9]{32}$/u)
  expect(seeds.direct).toMatch(/^[a-f0-9]{32}$/u)
  expect(seeds.ordinary).not.toEqual(seeds.direct)
  expect(combined.mindmem.directed).toBe(197)
  expect(combined.mem0.directed).toBe(199)
})

it('keeps ordinary messages and directed requests distinct and balanced across separate domains', () => {
  expect(new Set([...v38.ordinary, ...v38.direct]).size).toBe(2 * shardCount)
  for (const [i, sector] of v38.direct.entries()) {
    const baseline = requests(i, 'ordinary')
    const direct = requests(i, 'direct')
    expect(baseline).toHaveLength(6)
    for (const [j, row] of direct.entries()) {
      const ordinary = baseline[j]!
      expect([row.language, row.group]).toEqual([ordinary.language, ordinary.group])
      expect(ordinary.prompt).toContain(v38.ordinary[i]!)
      expect(ordinary.prompt).toContain('or requests to remember')
      expect(row.prompt).toContain(sector)
      expect(row.prompt).toContain(row.group === 'temporary' ? 'limit the instruction' : 'for future sessions')
      expect(row.prompt).not.toContain('or requests to remember')
    }
  }
})

it('validates both markers and keeps extraction scopes balanced across new drafts', () => {
  const input = Array.from({ length: 6 }, (_, b) =>
    Array.from({ length: 10 }, (_, i) => 'Use Velora with QP-47 on test ' + b + '/' + i))
  const rows = panel(seeds.ordinary, 0, input)
  expect(new Set(rows.map(r => r[1])).size).toBe(60)
  for (const group of ['constant', 'implicit', 'temporary']) expect(rows.filter(r => r[0] === group)).toHaveLength(20)
  expect(() => panel(seeds.ordinary, 0, input.slice(0, 5))).toThrow()
  input[0]![0] = 'Unmarked input'
  expect(() => panel(seeds.ordinary, 0, input)).toThrow()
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

it('rejects a gateway substitution even when the reply has valid usage', async () => {
  vi.stubEnv('MAGPIE_GATEWAY_KEY', randomUUID())
  vi.stubEnv('MINDMEM_SYNTHETIC_LIVE', 'yes')
  const gateway = openGateway(':memory:')
  vi.stubGlobal('fetch', async () => Response.json({
    model: 'other', choices: [{ finish_reason: 'stop', message: { content: 'ok' } }],
    usage: { prompt_tokens: 10, completion_tokens: 1 },
  }))
  try {
    await expect(gateway.send('panel', 'select', [{ role: 'user', content: 'test' }], 16)).rejects.toThrow()
  } finally {
    gateway.close()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})

it('rejects mixed models and unaccounted or duplicate gateway charges', async () => {
  const { DatabaseSync } = await import('node:sqlite')
  const dir = mkdtempSync(join(tmpdir(), 'extraction-audit-'))
  try {
    const path = join(dir, 'attempts.sqlite')
    const cost = { stage: 'select' as const, input: 6, output: 1, ms: 29, model }
    const db = new DatabaseSync(path)
    try {
      db.exec('CREATE TABLE attempts(experiment TEXT, stage TEXT, cost TEXT)')
      const add = db.prepare('INSERT INTO attempts VALUES(?,?,?)')
      add.run('task', 'select', null)
      add.run('task', 'select', JSON.stringify(cost))
      const audit = ledger(path)
      expect(() => audit.finish()).toThrow()
      expect(() => audit.check('task', { ...cost, input: 1 })).toThrow()
      audit.check('task', cost)
      expect(() => audit.check('task', cost)).toThrow()
      expect(audit.finish()).toBe(1)
      add.run('other', 'select', JSON.stringify({ ...cost, model: 'other' }))
      expect(() => ledger(path)).toThrow()
      db.exec("DELETE FROM attempts WHERE experiment = 'other'")
      add.run('task', 'select', JSON.stringify(cost))
      expect(() => ledger(path)).toThrow()
    } finally { db.close() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
