/** Additional offline check for an identical edit with two already recorded, different failures. */
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'

const failed = z.object({
  patch: z.record(z.string(), z.unknown()),
  verdict: z.literal('regression failed'),
  fault: z.record(z.string(), z.unknown()),
})

/** Check a fixed batch without choosing a better outcome. Both complete observations must recur. */
export function repeatedFailure(recorded: unknown, run: () => { verdict: string; fault?: unknown }) {
  const pair = z.tuple([failed, failed]).safeParse(recorded).data
  if (!pair || !isDeepStrictEqual(pair[0].patch, pair[1].patch) || isDeepStrictEqual(pair[0].fault, pair[1].fault)) return
  const samples = 32
  const matches = [0, 0]
  let otherFailures = 0
  for (let i = 0; i < samples; i++) {
    const result = run()
    assert.equal(result.verdict, 'regression failed')
    assert(result.fault)
    const index = pair.findIndex(r => isDeepStrictEqual(result.fault, r.fault))
    if (index < 0) otherFailures++
    else matches[index] = matches[index]! + 1
  }
  assert(matches.every(n => n > 0), 'Unreproduced failure evidence')
  return { samples, matches, otherFailures }
}
