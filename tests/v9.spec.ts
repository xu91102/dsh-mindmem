import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { panel } from '../research/v9/auto.ts'
import { reader } from '../research/v9/input.ts'
import { loadRank } from '../research/v9/io.ts'
import { sha, timelines } from '../research/v9/tasks.ts'

const seed = '0123456789abcdef0123456789abcdef'

it('keeps labels out of reader requests and resolves elapsed time from dated evidence', () => {
  const histories = timelines(seed)
  expect(histories).toHaveLength(50)
  for (const history of histories) {
    expect(history.questions).toHaveLength(6)
    for (const q of history.questions) {
      const entries = q.expected.map(i => history.entries[i]!)
      expect(new Set(entries).size).toBe(2)
      if (q.group === 'time' && /^\d+$/u.test(q.answer)) {
        const [start, end] = entries.map(row => Date.parse(row.date))
        expect(end! - start!).toBe(Number(q.answer) * 86400000)
      }
      const content = JSON.parse(reader(history, q, q.expected.toReversed())[1]!.content)
      const sorted = entries.toSorted((a, b) => a.date.localeCompare(b.date))
      expect(content).toEqual({ question: q.question, notes: sorted.map(row => [row.date, (Date.parse(row.date) - Date.parse(sorted[0]!.date)) / 86400000, row.quote]) })
    }
  }
})

it('rejects repeated sources and a rank file copied across histories', () => {
  const root = mkdtempSync(join(tmpdir(), 'v9-check-'))
  try {
    const history = timelines(seed)[0]!
    const ranks = history.questions.map(() => ({ selected: [0, 1], fixed: [0, 1], queryMs: 1 }))
    const arm = { ranks, indexMs: 1 }
    mkdirSync(join(root, 'ranks'))
    const save = () => writeFileSync(join(root, 'ranks/0.json'), JSON.stringify({
      hash: sha(JSON.stringify(history)), mindmem: arm, mem0: arm,
    }))
    save()
    expect(loadRank(root, 0, history).mindmem).toEqual(arm)
    expect(() => loadRank(root, 0, { ...history, id: 'different' })).toThrow()
    ranks[0]!.selected = [0, 0]
    save()
    expect(() => loadRank(root, 0, history)).toThrow()
  } finally { rmSync(root, { recursive: true, force: true }) }
})

it('validates both markers and keeps extraction scopes balanced across new drafts', () => {
  const input = Array.from({ length: 6 }, (_, b) =>
    Array.from({ length: 10 }, (_, i) => 'Use Velora with QP-47 on test ' + b + '/' + i))
  const rows = panel(seed, 0, input)
  expect(new Set(rows.map(r => r[1])).size).toBe(60)
  for (const group of ['constant', 'implicit', 'temporary']) expect(rows.filter(r => r[0] === group)).toHaveLength(20)
  expect(() => panel(seed, 0, input.slice(0, 5))).toThrow()
  input[0]![0] = 'Unmarked input'
  expect(() => panel(seed, 0, input)).toThrow()
})

it('rejects mixed models, stale inputs and unrelated or unaccounted-for gateway charges', async () => {
  const { DatabaseSync } = await import('node:sqlite')
  const { ledger } = await import('../research/v9/results.ts')
  const { checked } = await import('../research/v9/io.ts')
  const { model } = await import('../research/live-gateway.ts')
  const dir = mkdtempSync(join(tmpdir(), 'v9-audit-'))
  try {
    const file = join(dir, 'answer.json')
    const path = join(dir, 'attempts.sqlite')
    const cost = { stage: 'answer' as const, input: 6, output: 1, ms: 29, model }
    const row = { cost, request: sha('[]'), content: 'ok' }
    writeFileSync(file, JSON.stringify(row))
    expect(checked(file, 'answer', [])).toEqual(row)
    expect(() => checked(file, 'judge', [])).toThrow()
    expect(() => checked(file, 'answer', [{ role: 'user', content: 'different' }])).toThrow()
    writeFileSync(file, JSON.stringify({ ...row, cost: { ...cost, model: 'other' } }))
    expect(() => checked(file, 'answer', [])).toThrow()
    const db = new DatabaseSync(path)
    try {
      db.exec('CREATE TABLE attempts(experiment TEXT, stage TEXT, cost TEXT)')
      const add = db.prepare('INSERT INTO attempts VALUES(?,?,?)')
      add.run('task', 'answer', null)
      add.run('task', 'answer', JSON.stringify(cost))
      const audit = ledger(path)
      expect(() => audit.finish()).toThrow()
      expect(() => audit.check('task', { ...cost, input: 1 })).toThrow()
      audit.check('task', cost)
      expect(() => audit.check('task', cost)).toThrow()
      expect(audit.finish()).toBe(1)
      add.run('task', 'answer', JSON.stringify(cost))
      expect(() => ledger(path)).toThrow()
    } finally { db.close() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
