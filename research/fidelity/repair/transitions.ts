/** Experimental retry evidence used only by the paired probe. */
import type { z } from 'zod'
import type { diagnostic } from '../../../src/investigation.ts'

/** Event adjacency is measured in the edited file before line remapping. Frames can differ. */
export function transitions(execution?: z.infer<typeof diagnostic>['execution']) {
  if (!execution?.edit) return
  const { first, inserted, reached } = execution.edit
  const replacementEvents: number[] = []
  const gaps: { fromEvent: number; toEvent: number }[] = []
  for (const [i, n] of execution.lines.entries()) {
    if (n >= first && n < first + inserted) replacementEvents.push(i + 1)
    if (i && n > execution.lines[i - 1]! + 1) gaps.push({ fromEvent: i, toEvent: i + 1 })
  }
  return {
    evidence: { replacementEvents, seenOnlyBeforeTail: reached && !replacementEvents.length, gaps },
    instruction: [
      'Compare the last transitions before failure with the original path. A gap means two consecutive events with increasing, nonadjacent line numbers in the executed file. Check the source for calls, non-executable lines or branches before inferring what happened.',
      'The test may call the same code multiple times. seenOnlyBeforeTail means the replacement was observed only earlier. replacementEvents lists its event IDs in the visible tail.',
      'Check the guard before a bypassed body. Changing only the body cannot affect a path that skips it. Check the values being compared and how callers transform them before deciding which expression to change.',
    ].join(' '),
  }
}
