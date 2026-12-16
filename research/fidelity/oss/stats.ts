import assert from 'node:assert/strict'

/** Compare per-project completion differences without treating repeats as independent. */
export function signTest(differences: number[]) {
  const wins = differences.filter(n => n > 0).length
  const losses = differences.filter(n => n < 0).length
  const n = wins + losses
  let count = 1, coefficient = 1
  for (let i = 1; i <= Math.min(wins, losses); i++) {
    coefficient *= (n - i + 1) / i
    count += coefficient
  }
  return { wins, losses, ties: differences.length - n, p: Math.min(1, 2 * count / 2 ** n) }
}

/** A lowercase hex digit encodes (config index × 4 + prefix index), x is an invalid action. */
export function grade(actions: string[], expected: string) {
  assert.equal(actions.length, expected.length)
  assert.match(expected, /^[0-9a-f]+$/u)
  let first = 0, passed = 0, invalid = 0, attempts = 0
  for (const [i, turns] of actions.entries()) {
    assert.match(turns, /^[0-9a-fx]{1,2}$/u)
    assert.equal(turns.length === 1, turns[0] === expected[i])
    first += Number(turns.length === 1)
    passed += Number(turns.at(-1) === expected[i])
    invalid += turns.split('x').length - 1
    attempts += turns.length
  }
  return { tasks: actions.length, first, passed, invalid, attempts }
}
