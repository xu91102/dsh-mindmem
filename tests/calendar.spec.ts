import { expect, it } from 'vitest'
import { render } from '../src/index.ts'
import type { Evidence } from '../src/reasoner.ts'

function record(quote: string, time: number): Evidence {
  return { key: String(time), quote, kind: 'project', cue: 'release', session: 'session', seq: time, time, start: 0, length: quote.length }
}

const rows = [record('2025-01-01 上线', 1), record('2024年12月31日签字', 2)]
const task = 'How many days apart?'

it('adds a complete calendar within the byte limit without displacing sources', () => {
  const plain = render(rows, 2000)!
  const dated = render(rows, 2000, false, undefined, task)!
  expect(dated).toContain('{"2024-12-31":0,"2025-01-01":1}')
  expect(render(rows, Buffer.byteLength(dated), false, undefined, task)).toBe(dated)
  expect(render(rows, Buffer.byteLength(dated) - 1, false, undefined, task)).toBe(plain)
  expect(render([record('2022年2月1日' + '很长'.repeat(300), 0), ...rows], 1500, false, undefined, task)).toBe(dated)
  expect(render(rows, 2000, false, undefined, 'Who approved?')).toBe(plain)
  expect(render(rows, 2000, true, undefined, task)).toBe(render(rows, 2000, true))
})

it('ignores partial, impossible and duplicate dates and never uses message times', () => {
  const invalid = [rows[0]!, record('1月2日 2025年1月1日 2025年2月29日 2024-02-30 12025-01-02 2025-01-021 ref2025-01-03 2025-01-04beta', 86500000)]
  expect(render(invalid, 2000, false, undefined, '哪个更早？')).toBe(render(invalid, 2000))
})

it('orders single-date quotes by event day while preserving ties and uncertain order', () => {
  const sameDay = record('2024-12-31 复核', 3)
  const evidence = [...rows, sameDay]
  const order = (items: Evidence[], temporal?: string) => render(items, 2000, false, undefined, temporal)!
    .split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line).key)
  expect(order(evidence)).toEqual(['1', '2', '3'])
  expect(order(evidence, '哪个先完成？')).toEqual(['2', '3', '1'])
  for (const ambiguous of ['暂无日期', '从2024-04-01到2024-04-02', '2024-02-31 改为 2024-03-02']) {
    expect(order([...rows, record(ambiguous, 4)], task)).toEqual(['1', '2', '4'])
  }
})

it.each(['谁最早签字？', '谁最后签字？', 'Who signed earliest?', 'Who signed last?'])(
  'explains how to compare matching events and handles same-day ties for %s', question => {
    const records = [...rows, record('2024-12-31 确认', 3)]
    const text = render(records, 2000, false, undefined, question)!
    expect(text).toContain('smaller')
    expect(text).toContain('tie')
    expect(text).toContain('{"2024-12-31":0,"2025-01-01":1}')
    expect(text.split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line).quote))
      .toEqual([records[1]!.quote, records[2]!.quote, records[0]!.quote])
  })

it('does not sort unrelated questions about a last name', () => {
  expect(render(rows, 2000, false, undefined, 'What is her last name?')).toBe(render(rows, 2000))
})
