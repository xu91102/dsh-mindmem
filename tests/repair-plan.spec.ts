import { expect, it } from 'vitest'
import * as memory from '../src/index.ts'

const lines = [[20, 'def clean(value):'], [21, '    return value'], [22, '']] as const
const limits = { maxRemoved: 2, maxInserted: 2, maxChars: 60 }
const valid = { first: 21, last: 21, replacement: '    return value.strip()' }

it('rejects a non-contiguous source window and invalid limits before the model runs', () => {
  expect(() => memory.preparePatch([lines[0], lines[2]], limits)).toThrow(/window/)
  expect(() => memory.preparePatch([], limits)).toThrow(/window/)
  expect(() => memory.preparePatch(lines, { ...limits, maxRemoved: 0 })).toThrow()
})

it('identifies bounds, redundant edits and output limits and gives the actor specific retry feedback', () => {
  const plan = memory.preparePatch(lines, limits)
  expect(plan.window).toEqual({ first: 20, last: 22, ...limits })
  expect(plan.inspect(valid)).toBeUndefined()
  expect(plan.inspect(null)).toBe('format')
  expect(plan.inspect({ ...valid, first: 19 })).toBe('window')
  expect(plan.inspect({ ...valid, first: 22 })).toBe('range')
  expect(plan.inspect({ ...valid, first: 20, last: 22 })).toBe('range')
  expect(plan.inspect({ ...valid, replacement: '    return value' })).toBe('unchanged')
  expect(plan.inspect({ ...valid, replacement: 'a\nb\nc' })).toBe('size')
  expect(plan.inspect({ ...valid, replacement: 'a'.repeat(61) })).toBe('size')
  const retry = plan.retry({ ...valid, first: 20, last: 22 }, 'range')
  expect(retry).toMatchObject({ reason: 'range', removed: 3, maxLast: 21 })
  expect(retry.advice).not.toBe(plan.retry(valid, 'regression').advice)
})

it('uses the same line separators in input and replacement checks', () => {
  expect(() => memory.preparePatch([[1, 'a\u2028b']], limits)).toThrow(/window/)
  expect(memory.preparePatch(lines, limits).inspect({ ...valid, replacement: 'a\u2028b\u2028c' })).toBe('size')
})

it('reports only meaningful counts and legal upper bounds when correcting bad coordinates', () => {
  const plan = memory.preparePatch(lines, limits)
  const reversed = plan.retry({ ...valid, first: 22, last: 20 }, 'range')
  expect(reversed.removed).toBeUndefined()
  expect(reversed.maxLast).toBe(22)
  expect(plan.retry({ ...valid, first: 5 }, 'window').maxLast).toBeUndefined()
})

it('uses only real lines in the source window even when a source file ends with a newline', async () => {
  const { splitLines } = await import('../src/repair.ts')
  expect(splitLines('x\n')).toEqual(['x'])
  expect(splitLines('x\r\n\r\n')).toEqual(['x', ''])
  expect(splitLines('')).toEqual([])
  const numbered = splitLines('x\n').map((s, i) => [i + 1, s] as const)
  expect(memory.preparePatch(numbered, limits).inspect({ first: 2, last: 2, replacement: 'y' })).toBe('window')
})
