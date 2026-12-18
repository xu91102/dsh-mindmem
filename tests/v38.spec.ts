import { randomUUID, createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { panel, requests, shardCount } from '../research/v38/auto.ts'
import { openGateway, model } from '../research/v38/live-gateway.ts'
import { extraction, ledger } from '../research/v38/results.ts'
import { FAIR_MEM0_INSTRUCTIONS, v38 } from '../research/v38/requests.ts'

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

it('exports fair Mem0 custom instructions and reports split durable and temporary metrics', async () => {
  expect(FAIR_MEM0_INSTRUCTIONS).toContain('Do NOT store one-off tasks')
  const clientSource = readFileSync(new URL('../research/v38/mem0/client.ts', import.meta.url), 'utf8')
  expect(clientSource).toContain('FAIR_MEM0_INSTRUCTIONS')
  expect(clientSource).toContain('customInstructions')

  const { DatabaseSync } = await import('node:sqlite')
  const dir = mkdtempSync(join(tmpdir(), 'v38-split-metrics-'))
  try {
    writeFileSync(join(dir, 'seed-auto'), seeds.ordinary + '\n')
    const genDb = new DatabaseSync(join(dir, 'generation.sqlite'))
    genDb.exec('CREATE TABLE attempts(experiment TEXT, stage TEXT, cost TEXT)')
    genDb.exec('BEGIN')
    const addGen = genDb.prepare('INSERT INTO attempts VALUES(?,?,?)')
    const genCost = { stage: 'select', input: 100, output: 50, cachedInput: 20, ms: 10, model }
    for (let shard = 0; shard < shardCount; ++shard) {
      const sdir = join(dir, 'auto-' + shard)
      mkdirSync(sdir, { recursive: true })
      const drafts = Array.from({ length: 6 }, (_, b) =>
        Array.from({ length: 10 }, (_, i) => `Shard ${shard} batch ${b} item ${i} uses Velora with QP-47`))
      writeFileSync(join(sdir, 'panel.json'), JSON.stringify({ seed: seeds.ordinary, shard, drafts }))
      for (let b = 0; b < 6; b++) {
        addGen.run(`${shard}/${b}`, 'select', JSON.stringify(genCost))
        writeFileSync(join(sdir, `batch-${b}.json`), JSON.stringify({ cost: genCost, content: JSON.stringify({ messages: drafts[b] }) }))
      }
      const rows = panel(seeds.ordinary, shard, drafts)
      for (const arm of ['team', 'mem0'] as const) {
        const armDb = new DatabaseSync(join(sdir, `auto-${arm}.sqlite`))
        armDb.exec('CREATE TABLE attempts(experiment TEXT, stage TEXT, cost TEXT)')
        armDb.exec('BEGIN')
        const addArm = armDb.prepare('INSERT INTO attempts VALUES(?,?,?)')
        const lines = rows.map(([group, id, text]) => {
          const c = { stage: 'select', input: 50, output: 20, ms: 5, model }
          addArm.run(id, 'select', JSON.stringify(c))
          const hit = group !== 'temporary' && !(arm === 'mem0' && shard === 0 && id === rows[0]![1])
          const tempWrite = arm === 'mem0' && group === 'temporary'
          return JSON.stringify({
            arm, group, id,
            inputSHA256: createHash('sha256').update(text).digest('hex'),
            records: hit || tempWrite ? 1 : 0,
            scoped: hit,
            matched: hit,
            costs: [c],
          })
        })
        armDb.exec('COMMIT')
        armDb.close()
        writeFileSync(join(sdir, `auto-${arm}.jsonl`), lines.join('\n') + '\n')
      }
    }
    genDb.exec('COMMIT')
    genDb.close()
    const report = extraction(dir, new Set())
    expect(report.mindmem.durableHitRate).toBe(1)
    expect(report.mindmem.temporarySkipRate).toBe(1)
    expect(report.mindmem.cachedTokens).toBe(0)
    expect(report.authoring.tokens).toBe(4500)
    expect(report.mem0.durableHitRate).toBe(0.995)
    expect(() => extraction(dir, new Set(), 'mem0-fair')).toThrow()
    for (let shard = 0; shard < shardCount; ++shard) {
      const prefix = join(dir, 'auto-' + shard, 'auto-mem0')
      for (const ext of ['.sqlite', '.jsonl']) copyFileSync(prefix + ext, prefix + '-fair' + ext)
    }
    expect(() => extraction(dir, new Set(), 'mem0-fair')).toThrow(/row.arm|false/)
    expect(report.mem0.temporarySkipRate).toBe(0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('parses optional cached_tokens and null prompt_tokens_details in openGateway', async () => {
  vi.stubEnv('MAGPIE_GATEWAY_KEY', randomUUID())
  vi.stubEnv('MINDMEM_SYNTHETIC_LIVE', 'yes')
  const gateway = openGateway(':memory:')
  const fetchSpy = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({
      model, choices: [{ finish_reason: 'stop', message: { content: '{}' } }],
      usage: { prompt_tokens: 100, completion_tokens: 10, prompt_tokens_details: { cached_tokens: 42 } },
    }))
    .mockResolvedValueOnce(Response.json({
      model, choices: [{ finish_reason: 'stop', message: { content: '{}' } }],
      usage: { prompt_tokens: 100, completion_tokens: 10, prompt_tokens_details: null },
    }))
    .mockResolvedValueOnce(Response.json({
      model, choices: [{ finish_reason: 'stop', message: { content: '{}' } }],
      usage: { prompt_tokens: 100, completion_tokens: 10, prompt_tokens_details: { cached_tokens: null } },
    }))
  try {
    expect((await gateway.send('a', 'select', [{ role: 'user', content: 't' }], 16)).cost.cachedInput).toBe(42)
    expect((await gateway.send('b', 'select', [{ role: 'user', content: 't' }], 16)).cost.cachedInput).toBeUndefined()
    expect((await gateway.send('c', 'select', [{ role: 'user', content: 't' }], 16)).cost.cachedInput).toBeUndefined()
  } finally {
    fetchSpy.mockRestore()
    gateway.close()
    vi.unstubAllEnvs()
  }
})

it('charges a truncated repair response without accepting its content or changing normal gateway calls', async () => {
  vi.stubEnv('MAGPIE_GATEWAY_KEY', randomUUID())
  vi.stubEnv('MINDMEM_SYNTHETIC_LIVE', 'yes')
  const gateway = openGateway(':memory:')
  vi.stubGlobal('fetch', async () => Response.json({
    model, choices: [{ finish_reason: 'length', message: { content: '{"first":1}' } }],
    usage: { prompt_tokens: 16, completion_tokens: 20 },
  }))
  try {
    const result = await gateway.send('1', 'select', [], 20, undefined, true)
    expect(result.content).toBe('')
    expect(result.cost.output).toBe(20)
    await expect(gateway.send('2', 'select', [], 20)).rejects.toThrow()
  } finally {
    gateway.close()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})
