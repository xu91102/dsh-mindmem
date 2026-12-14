import { expect, it } from 'vitest'
import { timelines } from '../research/v9/tasks.ts'
import { panelNames } from '../research/v10/panel.ts'
import { conciseReader } from '../research/v10/reader.ts'

it('reserves unique bilingual task texts across 50 new timelines', () => {
  const seed = '01010101010101010101010101010101'
  const histories = timelines(seed, panelNames(seed))
  expect(new Set(histories.flatMap(h => h.questions.map(q => q.question))).size).toBe(300)
  for (const h of histories) {
    expect(h.entries).toHaveLength(36)
    for (const q of h.questions) {
      expect(new Set(q.expected).size).toBe(2)
      const notes = q.expected.map(i => h.entries[i]!)
      if (q.group === 'time' && /^\d+$/u.test(q.answer)) {
        expect((Date.parse(notes[1]!.date) - Date.parse(notes[0]!.date)) / 86400000).toBe(Number(q.answer))
      }
      const messages = conciseReader(h, q, q.expected)
      const original = conciseReader(h, { ...q, answer: 'hidden', expected: [17, 28] }, q.expected)
      expect(messages).toEqual(original)
      for (const note of notes) expect(messages[1]!.content).toContain(note.quote)
    }
  }
})

it('resamples complete paired histories separately for public questions and timelines', async () => {
  const { pairedInterval } = await import('../research/v10/interval.ts')
  const pair = (i: number, group: 'public' | 'time' | 'updates', better: boolean) =>
    ({ i, group, mindmem: { correct: better }, mem0: { correct: !better } })
  const paired = [pair(1, 'public', true), pair(2, 'public', true),
    pair(3, 'time', true), pair(3, 'updates', false), pair(4, 'time', false), pair(4, 'updates', true)]
  const gap = (row: ReturnType<typeof pair>) => 100 * (Number(row.mindmem.correct) - Number(row.mem0.correct))
  // Each timeline cancels internally, while each public question contributes one extra correct answer.
  expect(pairedInterval(paired, gap)).toEqual([33.33, 33.33])
  expect(pairedInterval([pair(0, 'public', true), pair(1, 'public', false)], gap)).toEqual([-100, 100])
})

it('keeps qualified public titles separate and orders each set of originals without exposing skipped notes', () => {
  const entries = ['North (label): Rounds start on Friday.', 'North (label): Never pass this note.',
    'North (label): Rounds end on Saturday.', 'North (studio): Founded in Lisbon.']
    .map((quote, index) => ({ quote, index, date: '', session: 'session' }))
  const q = { question: 'What is the schedule at North?', answer: 'private', expected: [0, 2], group: 'public' as const }
  const messages = conciseReader({ entries, questions: [q], id: 'sample' }, q, [2, 3, 0])
  const { notes } = JSON.parse(messages[1]!.content)
  expect(notes).toEqual([['North (label)', 'Rounds start on Friday.', 'Rounds end on Saturday.'],
    ['North (studio)', 'Founded in Lisbon.']])
})

it('reports timing gaps in milliseconds with the same history weighting as accuracy', async () => {
  const { pairedInterval } = await import('../research/v10/interval.ts')
  const rows = [{ i: 0, group: 'public', gap: 12 }, { i: 1, group: 'time', gap: -25 },
    { i: 1, group: 'updates', gap: -45 }]
  expect(pairedInterval(rows, row => row.gap)).toEqual([-19.33, -19.33])
})

it('rejects extraction inputs from a different study or development batch before scoring', async () => {
  const { readFileSync } = await import('node:fs')
  const { assertStudySeeds } = await import('../research/v9/io.ts')
  const v9 = JSON.parse(readFileSync(new URL('../research/v9/summary.json', import.meta.url), 'utf8'))
  const v10 = JSON.parse(readFileSync(new URL('../research/v10/summary.json', import.meta.url), 'utf8'))
  expect(() => assertStudySeeds('v10', v10.seed, v10.extractionSeed)).not.toThrow()
  expect(() => assertStudySeeds('v10', v10.seed, v9.extractionSeed)).toThrow(/extraction seed/u)
  expect(() => assertStudySeeds('v10', v10.seed, '0'.repeat(32))).toThrow(/extraction seed/u)
  expect(() => assertStudySeeds('v9', v10.seed, v9.extractionSeed)).toThrow(/question seed/u)
})
