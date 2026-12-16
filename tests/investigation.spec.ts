import { expect, it } from 'vitest'
import * as memory from '../src/index.ts'

const snippet = { symbol: 'List', file: 'lib/nodes.py', first: 11, lines: ['class List:', '    tight = True'] }
const fault = { exception: 'AttributeError', member: 'loose', line: 30 } as const
const hypothesis = { wrongAssumption: 'Loose is a declared flag.', appliesWhen: 'List has a tight flag.' }

it('expands only selected IDs from a host-authorized snapshot, without letting the model supply paths', () => {
  const copy = structuredClone(snippet)
  const plan = memory.preparePatchInquiry([copy, { ...snippet, symbol: 'Foo' }])
  copy.lines[0] = 'mutated'
  expect(plan.menu[0]).toEqual({ id: 1, symbol: snippet.symbol, file: snippet.file, first: 11 })
  expect(plan.expand({ read: [1] })).toEqual([{ id: 1, ...snippet }])
  for (const choice of [{ read: ['../x'] }, { read: [1, 1] }, { read: [1, 2, 3] }, { read: [2, 9] }, { read: [] }]) {
    expect(plan.expand(choice)).toEqual([])
  }
})

it('omits private and out-of-scope excerpts and enforces source limits before inspection', () => {
  const bad = [{ file: '../secret' }, { file: '/abs' }, { first: 0 }, { lines: ['a\nb'] },
    { lines: ['password = "example-password-12345"'] }, { lines: ['x'.repeat(3000)] }]
  expect(memory.preparePatchInquiry(bad.map(change => ({ ...snippet, ...change }))).menu).toEqual([])
})

it('requires bounded evidence and fails closed on raw logs, sensitive hypotheses and invented outcomes', () => {
  const basis = { ...fault, stage: 'original' as const }
  expect(memory.patchReview(basis, hypothesis)).toEqual({ basis, hypothesis })
  expect(memory.patchReview({ ...basis, raw: 'log' }, hypothesis)).toBeUndefined()
  expect(memory.patchReview(basis, { ...hypothesis, appliesWhen: 'password = "example-password-12345"' })).toBeUndefined()
  expect(memory.patchReview(basis, { ...hypothesis, verified: true })).toBeUndefined()
  expect(memory.patchReview({ ...basis, member: '../a' }, hypothesis)).toBeUndefined()
  expect(memory.patchReview({ ...basis, exception: 'timeout' }, hypothesis)).toBeUndefined()
})

it('drops credential-like member names before a checker diagnostic reaches the model', async () => {
  const { diagnostic } = await import('../src/investigation.ts')
  const member = 'ghp_' + 'A'.repeat(32)
  expect(diagnostic.parse({ ...fault, member })).toEqual({ exception: 'AttributeError', line: 30 })
  expect(JSON.stringify(memory.patchReview({ ...fault, member, stage: 'rejected' }, hypothesis))).not.toContain(member)
})

it('accepts a bounded difference between two strings without accepting literal characters', () => {
  const basis = { stage: 'rejected', exception: 'AssertionError' }
  const text = { type: 'str', length: 5 }
  const difference = { offset: 0, actual: 'whitespace', expected: 'text' }
  const review = (firstDifference: unknown, actual: unknown = text) =>
    memory.patchReview({ ...basis, comparison: { actual, expected: text, firstDifference } }, hypothesis)
  expect(review(difference)?.basis.comparison?.firstDifference).toEqual(difference)
  expect(review({ ...difference, expected: 'a' })).toBeUndefined()
  expect(review({ ...difference, offset: 256 })).toBeUndefined()
  expect(review(difference, { type: 'list', length: 1 })).toBeUndefined()
})
