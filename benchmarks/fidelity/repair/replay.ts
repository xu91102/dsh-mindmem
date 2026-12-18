/** Private scoring only. Hash-randomized lookups may produce multiple recorded paths. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

function outcome(value: unknown) {
  return JSON.parse(JSON.stringify(value, (key, v) => key === 'execution' ? v?.edit : v))
}

/** Re-run only the fixed local regression. Require the complete recorded trace and stable outcomes. */
export class Replay<T> {
  private readonly samples = new Map<string, T[]>()
  private readonly limit: number
  constructor(limit: number) { this.limit = limit }
  get size() { return this.samples.size }
  match(key: string, expected: unknown, run: () => T, select: (r: T) => unknown = r => r): T {
    const seen = this.samples.get(key) ?? []
    this.samples.set(key, seen)
    for (const sample of seen) {
      assert.deepEqual(outcome(select(sample)), outcome(expected))
      if (isDeepStrictEqual(select(sample), expected)) return sample
    }
    for (let i = 0; i < this.limit; i++) {
      const value = run()
      const actual = select(value)
      assert.deepEqual(outcome(actual), outcome(expected))
      if (!seen.some(v => isDeepStrictEqual(select(v), actual))) seen.push(value)
      if (isDeepStrictEqual(actual, expected)) {
        if (i || seen.length > 1) console.error('reproduced trace', key, 'runs', i + 1, 'variants', seen.length)
        return value
      }
    }
    assert.fail('Unreproduced trace for ' + key)
  }
}

type ScoredAttempt = { verdict: string; context?: { evidence: string; retry?: { chars: number; digest: string } } }

/** Compare the actual edits, checks, choices and evidence across empty-store requests. */
export function coldAttempts(attempts: readonly ScoredAttempt[]) {
  return attempts.map((attempt, index) => {
    if (!attempt.context?.retry) return attempt
    // Only MindMem logs this field. Cold retries must carry exactly the same empty input as their peers.
    assert.equal(index, 1)
    const { retry, ...context } = attempt.context
    assert.deepEqual(retry, { chars: 0, digest: createHash('sha256').update('').digest('hex') })
    return { ...attempt, context }
  })
}

/** Reasoning tokens are part of the revision study's measured completion. */
export function checkCompletion(cost: { output: number; reasoning?: number }) {
  assert(cost.output <= 4096 && (cost.reasoning ?? 0) <= cost.output)
}
