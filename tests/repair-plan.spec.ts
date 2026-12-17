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

it('checks the proposed span before drafting without choosing which lines to change', () => {
  const plan = memory.preparePatch(lines, limits)
  expect(plan.preview({ first: 21, last: 22 })).toEqual({ first: 21, last: 22, maxLast: 22, removed: 2 })
  expect(plan.preview({ first: 20, last: 22 })).toMatchObject({ problem: 'range', maxLast: 21, removed: 3 })
  expect(plan.preview({ first: 22, last: 20 })).toMatchObject({ problem: 'range', maxLast: 22 })
  expect(plan.preview({ first: 6, last: 20 })).toEqual({ problem: 'window' })
  expect(plan.preview({ first: 22, last: 23 })).toMatchObject({ problem: 'window', maxLast: 22 })
  for (const span of [{ first: 20 }, { first: 20, last: 21, file: 'other' }, { first: 20, last: '21' }, null]) {
    expect(plan.preview(span)).toEqual({ problem: 'format' })
  }
})

it('identifies only byte-identical outer lines when the proposed replacement exceeds the edit limits', () => {
  const plan = memory.preparePatch(lines, limits)
  const large = { first: 20, last: 22, replacement: 'def clean(value):\n    return value.strip()\n\n' }
  expect(plan.inspect(large)).toBe('range')
  const retry = plan.retry(large, 'range')
  expect(retry.omitUnchanged).toEqual({ leading: 1, trailing: 1, first: 21, last: 21 })
  expect(JSON.stringify(retry)).not.toContain('strip')
  expect(plan.inspect(large)).toBe('range')
  for (const replacement of ['def clean(value):\n    return value\n\n', 'def clean(value):\na\nb\nc\n\n',
    'def clean(value): \na\nb', 'other\ncontent\nelse']) {
    expect(plan.retry({ ...large, replacement }, 'range').omitUnchanged).toBeUndefined()
  }
  expect(plan.retry({ ...large, first: 19 }, 'range').omitUnchanged).toBeUndefined()
  expect(plan.retry(large, 'syntax').omitUnchanged).toBeUndefined()
})

it('represents the same edited file with the smallest legal span while rejecting changed context outside the window', () => {
  const plan = memory.preparePatch(lines, limits)
  const large = { first: 20, last: 22, replacement: 'def clean(value):\n    return value.strip()\n\n' }
  expect(plan.resolve(large)).toEqual({ edit: valid, omitted: { leading: 1, trailing: 1 } })
  expect(plan.resolve(valid)).toEqual({ edit: valid })
  expect(plan.resolve({ ...large, first: 19 })).toEqual({ problem: 'window' })
  expect(plan.resolve({ ...large, replacement: 'x\ny\nz' })).toEqual({ problem: 'range' })
  expect(plan.resolve({ ...large, replacement: 'def clean(value):\n    return value\n\n' })).toMatchObject({ problem: 'range' })
  const blank = { first: 20, last: 22, replacement: 'def clean(value):\n\n\n' }
  expect(plan.resolve(blank)).toEqual({ edit: { first: 21, last: 21, replacement: '\n' }, omitted: { leading: 1, trailing: 1 } })
})

it('preserves the entire line sequence for every approved normalization, including deletions and empty lines', async () => {
  const { splitLines, effectiveEdit, patchVerified, readPatchReceipt } = await import('../src/repair.ts')
  const code = ['a', '', 'b', 'b', ' ']
  const plan = memory.preparePatch(code.map((s, i) => [i + 1, s] as const), limits)
  const apply = (part: typeof valid) => [...code.slice(0, part.first - 1), ...splitLines(part.replacement), ...code.slice(part.last)]
  let checked = 0
  for (let first = 1; first <= code.length; first++) for (let last = first; last <= code.length; last++) {
    for (const inserted of [[], [''], ['b'], [' ', ''], ['a', 'a', 'b']]) {
      for (let i = first - 1; i < last; i++) for (let j = i + 1; j <= last; j++) {
        const result = [...code.slice(first - 1, i), ...inserted, ...code.slice(j, last)]
        const input = { first, last, replacement: result.join('\n') + (result.at(-1) === '' ? '\n' : '') }
        const resolved = plan.resolve(input)
        if ('problem' in resolved || !resolved.omitted) continue
        expect(plan.inspect(resolved.edit)).toBeUndefined()
        expect(apply(resolved.edit)).toEqual(apply(input))
        const log = patchVerified(undefined, 'a'.repeat(64), 'b'.repeat(64), resolved.omitted)
        expect(effectiveEdit(input, readPatchReceipt(log)!.omitted!)).toEqual(resolved.edit)
        checked++
      }
    }
  }
  expect(checked).toBeGreaterThan(30)
  expect(effectiveEdit(valid, { leading: 1, trailing: 0 })).toBeUndefined()
  expect(readPatchReceipt('{"verified":true,"omitted":{"leading":1,"trailing":0}}')).toBeUndefined()
})

it('accepts an identical-file signal only with a checked regression rejection and candidate digest', async () => {
  const { readPatchReceipt } = await import('../src/repair.ts')
  const rejected = { verified: false, check: 'b'.repeat(64), reason: 'regression', sameAsLastRejectedFile: true }
  const receipt = (fields: object) => readPatchReceipt(JSON.stringify(fields) + '\n[exit code: 1]')
  expect(receipt(rejected)).toBeUndefined()
  const withCandidate = { ...rejected, candidate: 'a'.repeat(64) }
  expect(receipt(withCandidate)).toMatchObject({ sameAsLastRejectedFile: true })
  expect(receipt({ ...withCandidate, reason: 'range' })).toBeUndefined()
})

it('shows the join between a rejected draft and the pristine file without dumping source or inventing a cause', () => {
  const plan = memory.preparePatch([[20, 'def f(value):'], [21, '\tif value:'], [22, '\t\treturn value'], [23, '\treturn None']], limits)
  const edit = { first: 21, last: 22, replacement: '    return value.strip()' }
  const result = plan.retry(edit, 'syntax')
  expect(result).toMatchObject({ layout: {
    original: [[21, '\t'], [22, '\t\t']], candidate: [[21, '    ']],
    before: [20, ''], after: [23, '\t'],
  } })
  expect(JSON.stringify(result)).not.toContain('value')
  expect(plan.retry({ ...edit, first: 1 }, 'window')).not.toHaveProperty('layout')
  expect(plan.retry({ ...edit, replacement: 'x'.repeat(90) }, 'size')).not.toHaveProperty('layout')
  expect(plan.retry({ ...edit, replacement: '' }, 'syntax')).toMatchObject({ layout: { candidate: [] } })
})
