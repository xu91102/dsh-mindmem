import { describe, expect, it, vi } from 'vitest'
import { assessTransfer, generalize, targetEvidence } from '../plugins/mindmem/transfer.ts'

const lines = [[7, '    if status:'], [8, '        return 1'], [9, '    return 0']] as const
const failure = { exception: 'AssertionError', execution: {
  lines: [3, 7, 9], frames: [{ call: 1 }, { call: 2, parent: 1, tests: [false] }, { call: 2, parent: 1 }], truncated: false,
} }
const pass = { ref: 'a', passed: true, exception: 'TypeError', wrongAssumption: 'Only text exists.', appliesWhen: 'Zero is valid.' }
const miss = { ...pass, ref: 'b', passed: false }
const cases = [pass, miss]
const answer = { condition: 'Allow zero', counterexample: 'Missing status', verify: 'Test both', passed: 1, failed: 2, event: 2 }
const clean = (s: string) => !s.includes('private')

describe('repair transfer after a real inspection', () => {
  it('binds the tentative comparison to a measured event in the authorized source window', async () => {
    const target = targetEvidence(lines, failure)
    const ask = vi.fn(async () => answer)
    const hint = await generalize('Preserve status', cases, ask, clean, target)
    expect(ask).toHaveBeenCalledWith(expect.any(String), expect.stringContaining('"tests":[false]'))
    expect(hint?.text).toContain('"line":7')
    expect(hint?.text).toContain('"event":2')
    expect(hint?.text).not.toContain('if status')
    expect(hint?.current(cases)).toBe(true)
    expect(hint?.current([pass])).toBe(false)
    expect(hint?.current([miss, { ...pass, passed: false }])).toBe(false)
  })

  it.each([0, 1, 4, 1.5, '2', undefined])('drops a claim with an unsupported event %s', async event => {
    const target = targetEvidence(lines, failure)
    expect(await generalize('Task', cases, async () => ({ ...answer, event }), clean, target)).toBeUndefined()
  })

  it('separates explicit abstention from rejected evidence without exposing a rejected response', async () => {
    const target = targetEvidence(lines, failure)
    const read = (data: unknown) => assessTransfer('Task', cases, async () => data, clean, target)
    expect(await read({ decision: 'skip' })).toEqual({ status: 'skip' })
    for (const value of [null, {}, [], { ...answer, decision: 'skip' }, { ...answer, condition: 'x'.repeat(201) }]) {
      expect(await read(value)).toEqual({ status: 'invalid-response' })
    }
    for (const value of [{ ...answer, event: 1 }, { ...answer, failed: 99 }, { ...answer, passed: 2 }]) {
      expect(await read(value)).toEqual({ status: 'invalid-citation' })
    }
    expect(await read({ ...answer, condition: 'private' })).toEqual({ status: 'protected' })
    const accepted = await read(answer)
    expect(accepted.status).toBe('contrast')
    expect(accepted.advice?.text).toContain(answer.counterexample)
    const one = await read({ decision: 'probe', probe: 1, event: 2, question: 'Which guard?', verify: 'Compare.' })
    expect(one.status).toBe('probe')
    expect(one.advice?.current([miss])).toBe(false)
    const ask = vi.fn(async () => answer)
    expect(await assessTransfer('Task', [], ask, clean, target)).toEqual({ status: 'no-evidence' })
    expect(await assessTransfer('private', cases, ask, clean, target)).toEqual({ status: 'protected' })
    expect(ask).not.toHaveBeenCalled()
  })

  it('allows a single cited case as an explicit question, without inventing a contrast', async () => {
    const target = targetEvidence(lines, failure)
    const ask = async () => ({ probe: 1, event: 2, question: 'Can a valid value be false?', verify: 'Test zero' })
    const advice = await generalize('Task', [miss], ask, clean, target)
    expect(advice?.text).toContain('"passed":false')
    expect(advice?.text).toContain('Can a valid value be false?')
    expect(advice?.text).not.toContain('condition')
    expect(await generalize('Task', [miss], ask, clean)).toBeUndefined()
  })

  it('accepts explicit matching decision tags without accepting mixed answers or overruling a skip', async () => {
    const target = targetEvidence(lines, failure)
    const read = (value: unknown) => generalize('Task', cases, async () => value, clean, target)
    const probe = { decision: 'probe', probe: 2, event: 3, question: 'Does the guard skip zero?', verify: 'Trace the second call.' }
    expect((await read(probe))?.text).toContain(probe.question)
    expect((await read({ ...answer, decision: 'contrast' }))?.text).toContain(answer.condition)
    for (const invalid of [
      { ...probe, decision: 'skip' }, { ...probe, decision: 'contrast' }, { ...probe, passed: 1 },
      { ...answer, decision: 'skip' }, { ...answer, decision: 'probe' }, { ...answer, decision: 'other' },
      { ...probe, event: 1 }, { ...probe, probe: 999 }, { ...probe, question: 'private' },
      { ...answer, decision: 'contrast', failed: answer.passed }, { ...probe, extra: true },
    ]) expect(await read(invalid)).toBeUndefined()
  })

  it('shows checked input relationships using request-local IDs without exposing the original identifier', async () => {
    const before = { ...pass, baseline: 'secret-origin' }
    const rejected = { ...miss, baseline: 'secret-origin' }
    const other = { ...miss, ref: 'c', baseline: 'other-origin' }
    const ask = vi.fn(async (_instruction: string, _text: string) => answer)
    const hint = await generalize('Task', [before, rejected, other], ask, clean, targetEvidence(lines, failure))
    const menu = ask.mock.calls[0]![1]
    expect(menu).not.toContain('origin')
    expect(JSON.parse(menu).cases.map((item: { sameInput?: number }) => item.sameInput)).toEqual([1, 1, undefined])
    expect(hint?.text).not.toContain('secret-origin')
    expect(hint?.current([before, { ...rejected, baseline: 'changed' }])).toBe(false)
  })

  it('offers a question or abstention when there is no pair to cite', async () => {
    const target = targetEvidence(lines, failure)
    const ask = vi.fn(async () => ({ decision: 'skip' }))
    await generalize('Task', [pass], ask, clean, target)
    expect(ask).toHaveBeenCalledWith(expect.not.stringContaining('"failed":'), expect.any(String))
    expect(ask).toHaveBeenCalledWith(expect.stringContaining('"probe":1,"event":2'), expect.any(String))
  })

  it('never sends unsafe data, missing observations or unmapped lines to a synthesis request', async () => {
    const ask = vi.fn(async () => answer)
    for (const target of [targetEvidence(lines, {}), targetEvidence([[7, 'private']], failure),
      targetEvidence([[8, 'not executed']], failure)]) {
      expect(await generalize('Task', cases, ask, clean, target)).toBeUndefined()
    }
    expect(ask).not.toHaveBeenCalled()
  })
})

it('shows only available receipt IDs in the model retention decision', async () => {
  const { chooseRetention } = await import('../src/patch.ts')
  const record = { key: 'edit', quote: 'fixed', cue: 'fixture', kind: 'lesson' as const, start: 0, length: 5, session: 's', seq: 3, time: 1 }
  const ask = vi.fn(async () => ({ decision: 'remember', keep: [1] }))
  const kept = await chooseRetention('Repair', [record], ask)
  expect(ask).toHaveBeenCalledWith(expect.stringContaining('"keep":[1]'), expect.any(String))
  expect([...kept]).toEqual(['edit'])
})

it('grounds a different revision in observed operands without passing source text, names or old line numbers', async () => {
  const { failureFacts } = await import('../plugins/mindmem/transfer.ts')
  const facts = failureFacts({ execution: { failure: { firstEvent: 2, moved: 'later' }, frames: [
    { call: 1, tests: [false], testTypes: ['int'] },
    { call: 2, parent: 1, wasNone: [false], noneTypes: ['bool'], changes: [{ name: 'private' }] },
    { call: 3, tests: [true], testTypes: ['list'] },
  ], lines: [40, 51, 63] } })
  expect(facts).toEqual({ moved: 'later', branches: [
    { call: 2, type: 'bool', wasNone: false }, { call: 3, type: 'list', truthy: true },
  ] })
  expect(failureFacts({ execution: { frames: [{ call: 1, tests: [true], testTypes: ['int'] }] } })).toBeUndefined()
  const old = { ...miss, differentVersion: true as const, rejected: facts }
  const ask = vi.fn(async (_s: string, _t: string) => ({ probe: 1, event: 2, question: 'Boolean allowed?', verify: 'Test it.' }))
  const hint = await generalize('Task', [old], ask, clean, targetEvidence(lines, failure))
  expect(JSON.parse(ask.mock.calls[0]![1]).cases[0].rejected).toEqual(facts)
  expect(hint?.text).toContain('"differentVersion":true')
  expect(hint?.current([miss])).toBe(false)
  const message = JSON.parse(hint!.text.split('\n').at(-1)!)
  expect(message.priorRejection).toEqual(facts)
  expect(message.event).toBe(2)
  const hidden = await generalize('Task', [{ ...old, differentVersion: undefined }], ask, clean, targetEvidence(lines, failure))
  expect(hidden?.text).not.toContain('priorRejection')
  expect(await generalize('Task', [pass, old], ask, clean)).toBeUndefined()
  expect(ask).toHaveBeenCalledTimes(2)
})

it('transfers only bounded failed-check observations, citing the actual run and dropping stale evidence', async () => {
  const { failedCheck, caseMenu } = await import('../plugins/mindmem/transfer.ts')
  const fault = { comparison: { actual: { type: 'str', length: 725 }, expected: { type: 'str', length: 811 },
    firstDifference: { offset: 93, actual: 'text', expected: 'newline' } },
    execution: { edit: { reached: true }, failure: { firstEvent: 2, moved: 'later' }, frames: [
      { call: 1, tests: [false], testTypes: ['int'] },
      { call: 882, tests: [true], testTypes: ['str'], changes: [{ name: 'private' }] },
      { call: 889, wasNone: [true], noneTypes: ['none'] },
      { call: 882, tests: [false], testTypes: ['bool'] },
    ] } }
  const observed = failedCheck(fault, 'candidate')
  const compact = { phase: 'candidate', moved: 'later', reached: true, branches: [
    { call: 1, type: 'str', truthy: true }, { call: 2, type: 'none', wasNone: true }, { call: 1, type: 'bool', truthy: false },
  ], comparison: { actual: 'str', expected: 'str', length: 'shorter', firstDifference: { actual: 'text', expected: 'newline' } } }
  expect(observed).toEqual(compact)
  const good = { ...pass, failedCheck: failedCheck({ comparison: fault.comparison }, 'original') }
  const bad = { ...miss, failedCheck: { ...observed!, private: 'private' } }
  const old = { ...good, ref: 'old', failedCheck: failedCheck(fault, 'priorRejection') }
  const ask = vi.fn(async (_s: string, _t: string) => answer)
  const hint = await generalize('Task', [good, bad, old], ask, clean, targetEvidence(lines, failure))
  expect(JSON.parse(ask.mock.calls[0]![1]).cases[1].failedCheck).toEqual(compact)
  const delivered = JSON.parse(hint!.text.split('\n').at(-1)!)
  expect(delivered.failedChecks).toEqual([good.failedCheck, compact])
  expect(delivered.call).toBe(2)
  expect(hint?.current([good, bad])).toBe(true)
  expect(hint?.current([good, { ...bad, failedCheck: { ...observed!, reached: false } }])).toBe(false)
  expect(caseMenu([{ ...pass, failedCheck: observed }, { ...miss, failedCheck: good.failedCheck }])
    .every(c => !c.failedCheck)).toBe(true)
  const forged = JSON.parse('{"phase":"candidate","moved":"private","reached":42,"comparison":{"actual":"private"},"branches":[null,{"call":2,"wasNone":true,"type":"str"}]}')
  expect(caseMenu([{ ...miss, failedCheck: forged }])[0]!.failedCheck).toBeUndefined()
  expect(failedCheck({ execution: { frames: [null, { tests: 'private', testTypes: 'private' }],
    failure: { firstEvent: 1 } } }, 'original')).toBeUndefined()
})

it('distinguishes a rejected retry from the failure it tried to explain and only shares cited observations', async () => {
  const { caseMenu, failedCheck } = await import('../plugins/mindmem/transfer.ts')
  const measured = failedCheck({ execution: { edit: { reached: true } } }, 'candidate')!
  const retry = { ...measured, reached: false, private: 'private' }
  const pair = { ...miss, failedCheck: measured, failedRetry: retry }
  const rows = [pass, pair, { ...miss, ref: 'other', failedRetry: measured }]
  const ask = vi.fn(async (_system: string, _text: string) => answer)
  const hint = await generalize('Task', rows, ask, clean, targetEvidence(lines, failure))
  const menu = JSON.parse(ask.mock.calls[0]![1]).cases
  const expected = { phase: 'candidate', reached: false, branches: [] }
  expect(menu[1].failedCheck.reached).toBe(true)
  expect(menu[1].failedRetry).toEqual(expected)
  const evidence = JSON.parse(hint!.text.split('\n').at(-1)!)
  expect(evidence.failedChecks).toEqual([measured])
  expect(evidence.failedRetry).toEqual(expected)
  expect(hint?.current([pass, { ...pair, failedRetry: measured }])).toBe(false)
  const bad = [{ ...pass, failedRetry: measured }, { ...miss, failedRetry: { ...measured, phase: 'original' as const } }]
  expect(JSON.stringify(caseMenu(bad))).not.toContain('failedRetry')
  const probe = await generalize('Task', rows, async () => ({ probe: 1, question: 'Check?', verify: 'Compare.', event: 2 }),
    clean, targetEvidence(lines, failure))
  expect(probe?.text).not.toContain('failedRetry')
})

it('requires an event in the failed assertion and keeps earlier calls available as context', async () => {
  const trace = { ...failure, execution: { ...failure.execution, failure: { firstEvent: 3 } } }
  const target = targetEvidence(lines, trace)
  const read = (event: number) => assessTransfer('Task', cases, async () => ({ ...answer, event }), clean, target)
  expect((await read(2)).status).toBe('invalid-citation')
  expect((await read(3)).status).toBe('contrast')
  expect(target.events.map(e => e.event)).toEqual([2, 3])
  const ask = vi.fn(async () => answer)
  expect((await assessTransfer('Task', cases, ask, clean, targetEvidence([lines[0]], trace))).status).toBe('no-evidence')
  expect(ask).not.toHaveBeenCalled()
})

it('grounds a retry on the rejected file, without falling back to a similarly numbered original event', async () => {
  const retry = {
    exception: 'TypeError', failure: { firstEvent: 4, moved: 'later' as const },
    events: [{ event: 2, line: 7, call: 1 }, { event: 4, line: '+1', call: 2, tests: [false] }],
  }
  const target = targetEvidence(lines, failure, retry, ['    if value:'])
  const ask = vi.fn(async (_prompt: string, _input: string) => ({ ...answer, event: 4 }))
  const result = await assessTransfer('Task', cases, ask, clean, target)
  expect(result.status).toBe('contrast')
  expect(result.advice?.text).toContain('"run":"rejected"')
  expect(result.advice?.text).toContain('"line":"+1"')
  expect(result.advice?.text).not.toContain('if value')
  const view = JSON.parse(ask.mock.calls[0]![1]).target
  expect(view.rejected.events[1]).toMatchObject({ event: 4, line: '+1', source: '    if value:', frame: { call: 2, tests: [false] } })
  expect(view.events[0]).toMatchObject({ line: 7, source: lines[0][1] })
  expect((await assessTransfer('Task', cases, async () => answer, clean, target)).status).toBe('invalid-citation')
  const invisible = targetEvidence(lines, failure, retry, [])
  expect((await assessTransfer('Task', cases, ask, clean, invisible)).status).toBe('no-evidence')
  expect(ask).toHaveBeenCalledTimes(1)
})

it('withholds causal advice when the failing assertion executed no target events', async () => {
  const before = targetEvidence(lines, { ...failure, assertion: {} })
  const after = targetEvidence(lines, failure, { ...targetEvidence(lines, failure), exception: 'AssertionError',
    assertion: { moved: 'later' } })
  const ask = vi.fn(async () => answer)
  for (const target of [before, after]) {
    expect(await generalize('Retry', cases, ask, clean, target)).toBeUndefined()
  }
  expect(ask).not.toHaveBeenCalled()
})
