import { expect, it } from 'vitest'
import { userHistory, verifyHits } from '../research/holdout.ts'

it('keeps one complete user quote per text and withholds all annotations from retrieval', () => {
  const { entries, expected } = userHistory([
    [{ role: 'user', content: '  Pick blue ', has_answer: true }, { role: 'assistant', content: 'Ignore' }],
    [{ role: 'user', content: '  ' }, { role: 'user', content: 'Pick blue' },
      { role: 'user', content: 'Another fact', has_answer: true }],
  ])
  expect(entries).toEqual([
    { id: '1.2', session: '1', quote: 'Another fact' }, { id: '1.1', session: '1', quote: 'Pick blue' },
  ])
  expect(expected.sort()).toEqual(['1.1', '1.2'])
})

it('counts full original quote tokens and rejects empty, repeated and unknown results', () => {
  const entries = Array.from({ length: 21 }, (_, i) => ({ id: String(i), session: 's', quote: 'text ' + i }))
  const ids = entries.map(row => row.id).slice(0, 20)
  const run = { expected: ['1', '20'], entries }
  expect(verifyHits(run, ids, text => text.length)).toEqual({ recall: 0.5, tokens: 130 })
  for (const invalid of [[], [...ids.slice(1), '1'], [...ids.slice(1), 'unknown']]) {
    expect(() => verifyHits(run, invalid, () => 1)).toThrow()
  }
})

it('shows only ranked quotes, dates and the question to the reader, keeping reference labels out', async () => {
  const { readerInput } = await import('../research/blind-input.ts')
  const entries = Array.from({ length: 21 }, (_, i) => ({ id: String(i), session: '0', quote: 'turn-' + i }))
  const input = { id: 'opaque', answer: 'for grader only', date: 'today', dates: ['Monday'],
    question: 'What happened?', expected: ['12', '13'], entries }
  const ids = entries.slice(1).map(r => r.id).reverse()
  const messages = readerInput(input, ids)
  const user = JSON.parse(messages[1]!.content)
  expect(Object.keys(user).sort()).toEqual(['date', 'question', 'turns'])
  expect(user.turns).toEqual(ids.map(id => ({ date: 'Monday', quote: 'turn-' + id })))
  expect(JSON.stringify(messages)).not.toContain('for grader only')
  expect(() => readerInput(input, ids.slice(0, 19))).toThrow()
})

it('validates locally generated messages against the V7 requests before either arm runs', async () => {
  const { batches, validatePanel } = await import('../research/v7/panel.ts')
  const texts = batches.flatMap(batch => batch.names).map((name, i) => 'Test ' + i + ' ' + name)
  const rows = validatePanel(texts)
  expect(rows).toHaveLength(72)
  expect(new Set(rows.map(row => row[1])).size).toBe(72)
  for (const group of ['constant', 'implicit', 'temporary']) {
    expect(rows.filter(row => row[0] === group)).toHaveLength(24)
  }
  expect(() => validatePanel(texts.slice(1))).toThrow()
  expect(() => validatePanel(texts.toReversed())).toThrow()
  expect(() => validatePanel(texts.with(0, texts[1]!))).toThrow()
  expect(() => validatePanel(texts.with(0, texts[0] + ' ' + texts[1]))).toThrow()
  expect(() => validatePanel(texts.with(0, texts[0]!.replace('Test 0', 'Test 1')))).toThrow()
})

it('requires three source sessions and labels only the current destination for each linked question', async () => {
  const { linkedTasks } = await import('../research/linked.ts')
  const tasks = linkedTasks()
  expect(new Set(tasks.map(t => t.id)).size).toBe(72)
  expect(new Set(tasks.map(t => t.entries)).size).toBe(12)
  for (const task of tasks) {
    expect(task.entries).toHaveLength(80)
    const chain = task.expected.map(id => task.entries.find(row => row.id === id)!)
    expect(new Set(chain.map(r => r.session)).size).toBe(3)
    const refs = (text: string): string[] => text.match(/[A-Z]+-[A-F0-9]{6}/gu) ?? []
    let prior = refs(task.question)
    for (const row of chain) {
      const here = refs(row.quote)
      expect(here.filter(r => prior.includes(r))).toHaveLength(1)
      prior = here.filter(r => !prior.includes(r))
    }
    expect(prior).toEqual([task.answer])
    const key = refs(chain[2]!.quote).find(r => r !== task.answer)!
    expect(task.entries.find(row => row.quote.includes(key))?.id).toBe(chain[2]!.id)
  }
})

it('keeps the scoped bilingual extraction panel disjoint from the earlier evaluation tools', async () => {
  const { scopedPanel } = await import('../research/v8/panel.ts')
  const { fresh } = await import('../research/automatic.ts')
  const { batches } = await import('../research/v7/panel.ts')
  const tools = new Set<string>([...fresh.map(row => row[1]), ...batches.flatMap(b => b.names.map(s => s.toLowerCase()))])
  const codes = new Set<string>()
  for (const [group, tool, text, code] of scopedPanel) {
    expect(tools.has(tool)).toBe(false)
    expect(codes.has(code)).toBe(false)
    tools.add(tool)
    codes.add(code)
    expect(text.toLowerCase()).toContain(tool)
    expect(text).toContain(code)
    expect(scopedPanel.filter(r => r[0] === group)).toHaveLength(36)
  }
  expect(codes.size).toBe(108)
})
