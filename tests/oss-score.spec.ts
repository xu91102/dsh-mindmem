import { it, expect } from 'vitest'
import { signTest, grade } from '../research/fidelity/oss/stats.ts'

it('counts independent project wins, excludes ties and keeps the two-sided tail', () => {
  expect(signTest([0, 0])).toEqual({ wins: 0, losses: 0, ties: 2, p: 1 })
  expect(signTest([1, 1, 1, 1, 1, 1, 1, 0])).toEqual({ wins: 7, losses: 0, ties: 1, p: 0.015625 })
  expect(signTest([-2, 1, 0]).p).toBe(1)
  expect(signTest([-1, -1, -1, -1, -1, -1, -1, -1, -1, 1]).p).toBeCloseTo(22 / 1024)
})

it('scores a retry once and refuses extra attempts, malformed choices or truncated paired results', () => {
  const expected = '09f'
  expect(grade(['0', 'e9', 'x3'], expected)).toEqual({ tasks: 3, first: 1, passed: 2, invalid: 1, attempts: 5 })
  for (const invalid of [['0', '9'], ['00', '9', 'f'], ['0', 'e', 'f'], ['z', '9', 'f'], ['x00', '9', 'f']]) {
    expect(() => grade(invalid, expected)).toThrow()
  }
})
