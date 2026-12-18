import { z } from 'zod'
import { grade } from './stats.ts'

/** A transport failure before a complete draft consumes no edit. A retry starts only after a failed draft. */
export function observedAttempts(resumed: string, discardedCalls: number) {
  grade([resumed])
  z.int().nonnegative().max(3).parse(discardedCalls)
  return discardedCalls < 2 ? resumed : 'f' + resumed[0]
}
