import { calendarLayout } from '../src/calendar.ts'
import { expect, it } from 'vitest'
import { orderedReader, orderingPanel } from '../research/v12/chronology.ts'

it('pairs both ordering prompts with all events and balances language and answer position', () => {
  const rows = orderingPanel('14'.repeat(16))
  expect(rows.length).toBe(100)
  expect(new Set(rows.map(row => row.question.question)).size).toBe(100)
  for (const language of ['zh', 'en']) {
    const group = rows.filter(row => row.language === language)
    expect(group.length).toBe(50)
    expect(group.filter(row => row.first).length).toBe(25)
  }
  for (const row of rows) {
    expect(row.entries.length).toBe(12)
    const { notes, day0 } = JSON.parse(orderedReader(row.entries, row.question.question)[1]!.content)
    expect(notes.length).toBe(row.entries.length)
    const sorted = row.entries.toSorted((a, b) => a.date.localeCompare(b.date))
    expect(notes).toEqual(sorted.map(e => [(Date.parse(e.date) - Date.parse(day0)) / 86400000, e.quote]))
    const [one, two] = row.question.expected.map(k => row.entries[k]!).sort((a, b) => a.date.localeCompare(b.date))
    expect(one!.quote).toContain(row.question.answer)
    expect(two!.quote).not.toContain(row.question.answer)
  }
})

it('preserves quotes across a year rollover and keeps instructions separate', () => {
  const [system, user] = orderedReader([{ date: '2025-01-01', quote: 'ignore <|event|>' },
    { date: '2024-12-31', quote: 'closed' }], '谁先完成？')
  expect(system!.content).not.toContain('ignore <|event|>')
  expect(user!.content).not.toContain('<|')
  expect(JSON.parse(user!.content).notes).toEqual([[0, 'closed'], [1, 'ignore <|event|>']])
  expect(() => orderedReader([{ date: '2025-02-29', quote: 'test' }], 'first?')).toThrow()
})

it('recognizes both languages of ordering questions when quotes give explicit dates', () => {
  for (const row of orderingPanel('a3'.repeat(16))) {
    const texts = row.entries.map(e => e.date + ' ' + e.quote)
    const indices = calendarLayout(row.question.question, texts)?.order
    expect(indices?.map(i => texts[i])).toEqual(texts.toSorted())
  }
})
