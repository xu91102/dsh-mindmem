import { expect, it } from 'vitest'
import { assertions } from '../research/v13/coding/grade.ts'
import { choice, directory, fingerprint, prepared, prompt, root, type Task } from '../research/v13/coding/protocol.ts'

const task: Task = {
  path: 'src/file.ts', line: 1, question: '?', test: 'private', filter: 'hidden', source: '...',
  options: ['one', 'two', 'three'],
}

it('accepts a single patch label and counts all other model replies as misses', () => {
  expect(choice('  B\n')).toBe(1)
  for (const text of ['A or C', 'A\nreturn 1', 'D', '']) expect(choice(text)).toBeNull()
})

it('changes only the notes between arms and withholds the grading inputs', () => {
  const empty = prompt(task, [])
  const recalled = prompt(task, ['note'])
  expect(JSON.parse(empty[1]!.content)).toEqual({
    path: task.path, question: task.question, source: task.source, patches: { A: 'one', B: 'two', C: 'three' }, notes: [],
  })
  expect(recalled[0]).toEqual(empty[0])
  expect(JSON.parse(recalled[1]!.content)).toEqual({ ...JSON.parse(empty[1]!.content), notes: ['note'] })
  expect(() => prompt(task, Array<string>(4).fill('note'))).toThrow()
  expect(() => prompt(task, ['字'.repeat(700)])).toThrow()
})

it('rejects duplicate or fabricated notes, changed tasks, ambiguous grades and a nonempty control', () => {
  const entries = [{ index: 0, quote: 'text', session: '0' }]
  const validator = prepared([task], entries)
  const alternatives = [0, 1, 2].map(index => ({
    fingerprint: fingerprint([task], entries),
    rows: [{ none: [], mindmem: [0], mem0: [0], passed: [0, 1, 2].map(i => i === index) }],
  }))
  const accepted = alternatives.filter(input => validator.safeParse(input).success)
  expect(accepted).toHaveLength(1)
  const data = accepted[0]!
  const row = data.rows[0]!
  expect(() => prepared([{ ...task, question: 'changed' }], entries).parse(data)).toThrow()
  for (const change of [{ mem0: [1] }, { mindmem: [0, 0] }, { none: [0] },
    { passed: [false, false, false] }, { passed: [true, true, false] }]) {
    expect(() => validator.parse({ ...data, rows: [{ ...row, ...change }] })).toThrow()
  }
})

it('distinguishes a failing assertion from a timeout, skipped test or broken test run', () => {
  function report(status: string, failureMessages: string[] = []) {
    return { success: status === 'passed', testResults: [{
      assertionResults: [{ status, fullName: 'test', failureMessages }],
    }] }
  }
  expect(assertions(report('passed'), 0).passed).toBe(true)
  expect(assertions(report('failed', ['AssertionError: mismatch']), 1).passed).toBe(false)
  expect(() => assertions(report('skipped'), 1)).toThrow()
  expect(() => assertions(report('passed'), null)).toThrow()
  expect(() => assertions(report('failed', ['AssertionError: mismatch', 'Timeout']), 1)).toThrow()
  expect(() => assertions(report('failed', ['Timeout']), 1)).toThrow()
})

it('rejects staging or loading private results inside the repository', () => {
  expect(() => directory(root)).toThrow()
  expect(() => directory(root + '/private', true)).toThrow()
})
