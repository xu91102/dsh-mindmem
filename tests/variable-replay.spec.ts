import { it, expect, vi } from 'vitest'
import { repeatedFailure } from '../research/fidelity/repair/observed/repeated.ts'

const sample = (n: number) => ({
  verdict: 'regression failed', fault: { exception: 'AssertionError', execution: { lines: [n] } },
})
const patch = { first: 1, last: 1, replacement: 'return x' }
const recorded = [1, 2].map(n => ({ patch, ...sample(n) }))

it('checks every scheduled run and reproduces both full diagnostics of one repeated failing edit', () => {
  let n = 0
  const result = repeatedFailure(recorded, () => sample((++n % 3) + 1))
  expect(n).toBe(32)
  expect(result).toEqual({ samples: 32, matches: [10, 11], otherFailures: 11 })
})

it('rejects a late pass, any different verdict or an unreproduced diagnostic', () => {
  for (const verdict of ['passed', 'invalid edit', 'syntax error']) {
    let n = 0
    expect(() => repeatedFailure(recorded, () => ++n === 32 ? { verdict } : sample(1 + n % 2))).toThrow()
    expect(n).toBe(32)
  }
  expect(() => repeatedFailure(recorded, () => sample(1))).toThrow()
})

it('keeps ordinary replay for unrelated edits, identical faults and mixed outcomes', () => {
  const run = vi.fn(() => sample(1))
  const [a, b] = recorded
  for (const rows of [[a], [a, a], [a, { ...b, patch: { ...patch, last: 2 } }], [a, { ...b, verdict: 'passed' }]]) {
    expect(repeatedFailure(rows, run)).toBeUndefined()
  }
  expect(run).not.toHaveBeenCalled()
})
