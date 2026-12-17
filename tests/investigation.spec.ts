import { expect, it } from 'vitest'
import * as memory from '../src/index.ts'
import { readPatchReceipt } from '../src/repair.ts'

const snippet = { symbol: 'List', file: 'lib/nodes.py', first: 11, lines: ['class List:', '    tight = True'] }
const fault = { exception: 'AttributeError', member: 'loose', line: 30 } as const
const hypothesis = { wrongAssumption: 'Loose is a declared flag.', appliesWhen: 'List has a tight flag.' }

it('expands only selected IDs from a host-authorized snapshot, without letting the model supply paths', () => {
  const copy = structuredClone(snippet)
  const plan = memory.preparePatchInquiry([copy, { ...snippet, symbol: 'Foo' }])
  copy.lines[0] = 'mutated'
  expect(plan.menu[0]).toEqual({ id: 1, symbol: snippet.symbol, file: snippet.file, first: 11 })
  expect(plan.expand({ read: [1] })).toEqual([{ id: 1, ...snippet }])
  for (const choice of [{ read: ['../x'] }, { read: [1, 1] }, { read: [1, 2, 3] }, { read: [2, 9] }, { read: [] }]) {
    expect(plan.expand(choice)).toEqual([])
  }
})

it('omits private and out-of-scope excerpts and enforces source limits before inspection', () => {
  const bad = [{ file: '../secret' }, { file: '/abs' }, { first: 0 }, { lines: ['a\nb'] },
    { lines: ['password = "example-password-12345"'] }, { lines: ['x'.repeat(3000)] }]
  expect(memory.preparePatchInquiry(bad.map(change => ({ ...snippet, ...change }))).menu).toEqual([])
})

it('requires bounded evidence and fails closed on raw logs, sensitive hypotheses and invented outcomes', () => {
  const basis = { ...fault, stage: 'original' as const }
  expect(memory.patchReview(basis, hypothesis)).toEqual({ basis, hypothesis })
  expect(memory.patchReview({ ...basis, raw: 'log' }, hypothesis)).toBeUndefined()
  expect(memory.patchReview(basis, { ...hypothesis, appliesWhen: 'password = "example-password-12345"' })).toBeUndefined()
  expect(memory.patchReview(basis, { ...hypothesis, verified: true })).toBeUndefined()
  expect(memory.patchReview({ ...basis, member: '../a' }, hypothesis)).toBeUndefined()
  expect(memory.patchReview({ ...basis, exception: 'timeout' }, hypothesis)).toBeUndefined()
})

it('keeps a complete checker explanation at the tool limit and rejects unsafe or oversized text without truncation', () => {
  const basis = { ...fault, stage: 'original' }
  const review = (wrongAssumption: string) => memory.patchReview(basis, { ...hypothesis, wrongAssumption })
  for (const n of [201, 236, 253, 800]) {
    const reason = 'The tested branch was entered. '.padEnd(n - 1, 'x') + '.'
    const item = review(reason)
    expect(item?.hypothesis.wrongAssumption).toBe(reason)
    expect(memory.patchVerified(item)).toContain(reason)
  }
  expect(review('x'.repeat(801))).toBeUndefined()
  expect(review('x'.repeat(255) + ' password = "example-password-12345"')).toBeUndefined()
})

it('drops credential-like member names before a checker diagnostic reaches the model', async () => {
  const { diagnostic } = await import('../src/investigation.ts')
  const member = 'ghp_' + 'A'.repeat(32)
  expect(diagnostic.parse({ ...fault, member })).toEqual({ exception: 'AttributeError', line: 30 })
  expect(JSON.stringify(memory.patchReview({ ...fault, member, stage: 'rejected' }, hypothesis))).not.toContain(member)
})

it('accepts a bounded difference between two strings without accepting literal characters', () => {
  const basis = { stage: 'rejected', exception: 'AssertionError' }
  const text = { type: 'str', length: 5 }
  const difference = { offset: 0, actual: 'whitespace', expected: 'text' }
  const review = (firstDifference: unknown, actual: unknown = text) =>
    memory.patchReview({ ...basis, comparison: { actual, expected: text, firstDifference } }, hypothesis)
  expect(review(difference)?.basis.comparison?.firstDifference).toEqual(difference)
  expect(review({ ...difference, expected: 'a' })).toBeUndefined()
  expect(review({ ...difference, offset: 256 })).toBeUndefined()
  expect(review(difference, { type: 'list', length: 1 })).toBeUndefined()
})

it('binds the actor judgement to literal memory evidence and an existing current source line', () => {
  const inquiry = memory.preparePatchInquiry([snippet])
  const history = 'Earlier successful fix: node.tight'
  const lines = [[8, '    return node.tight']] as const
  const assessment = { decision: 'adapt', history: 'node.tight', line: 8, current: 'return node.tight' }
  const selection = { read: [1], assessment }
  expect(inquiry.expand(selection)).toHaveLength(1)
  expect(inquiry.assess(selection, history, lines)).toEqual(assessment)
  for (const change of [{ history: 'fabricated' }, { current: 'return node.loose' }, { line: 7 }, { decision: 'execute' }]) {
    expect(inquiry.assess({ ...selection, assessment: { ...assessment, ...change } }, history, lines)).toBeUndefined()
  }
  expect(inquiry.assess({ read: [] }, history, lines)).toBeUndefined()
  expect(inquiry.assess(selection, '', lines)).toBeUndefined()
})

it('resolves model-selected IDs to bounded verbatim evidence from the supplied history and source', () => {
  const inquiry = memory.preparePatchInquiry([snippet])
  const lines = [[8, '    return node.tight'], [9, 'x'], [10, 'x'.repeat(161)]] as const
  const choice = { read: [1], assessment: { decision: 'reuse', evidence: 2, line: 8 } }
  const history = 'header\n  Use node.tight.\n' + 'a'.repeat(159) + '😀 ends'
  const refs = inquiry.references(history, lines)
  expect(refs.memory.map(row => row.text)).toEqual(['header', 'Use node.tight.', 'a'.repeat(159), '😀 ends'])
  refs.memory[1]!.text = 'changed'
  expect(refs.assess(choice)).toEqual({ decision: 'reuse', history: 'Use node.tight.', line: 8, current: 'return node.tight' })
  expect(inquiry.expand(choice)).toHaveLength(1)
  for (const change of [{ evidence: 0 }, { evidence: 5 }, { line: 7 }, { line: 9 }, { decision: 'execute' }, { history: 'invented' }]) {
    expect(refs.assess({ ...choice, assessment: { ...choice.assessment, ...change } })).toBeUndefined()
  }
  expect(refs.assess({ ...choice, assessment: { ...choice.assessment, line: 10 } })?.current).toHaveLength(160)
  expect(inquiry.references('', lines).assess(choice)).toBeUndefined()
  expect(inquiry.references('a'.repeat(9000), lines).memory.map(item => item.text).join('')).toHaveLength(8000)
})

it('maps the path of a rejected edit back to the source without treating new lines as old ones', () => {
  const original = { ...fault, execution: { lines: [27, 28, 30], truncated: false } }
  const edit = { first: 28, last: 28, inserted: 3, reached: true }
  const rejected = { ...fault, line: 32, execution: { lines: [27, 28, 30, 32], truncated: false, edit } }
  const plan = memory.preparePatchDiagnosis(original, rejected)
  expect(plan.original.steps).toEqual([27, 28, 30])
  expect(plan.rejected).toMatchObject({ steps: [27, '+1', '+3', 30], faultAt: 30, reached: true })
  const deleted = { ...edit, last: 30, inserted: 1, reached: false }
  expect(memory.preparePatchDiagnosis(original, {
    ...fault, execution: { lines: [27, 29, 30], truncated: false, edit: deleted },
  }).rejected).toMatchObject({ steps: [27, 31, 32], faultAt: 32, reached: false })
  expect(memory.preparePatchDiagnosis(fault, { exception: 'SyntaxError', line: 7 }).rejected?.faultAt).toBeUndefined()
})

it('accepts only bounded, consistent host events and keeps interpretations separate', () => {
  const edit = { first: 28, last: 28, inserted: 1, reached: true }
  const path = { lines: [27, 28, 30], truncated: false, edit }
  const review = (execution: unknown, stage = 'rejected') => memory.patchReview({ ...fault, execution, stage }, hypothesis)
  expect(review(path)?.basis.execution).toEqual(path)
  expect(review(path, 'original')).toBeUndefined()
  for (const invalid of [{ lines: [0] }, { lines: [27, 30] }, { lines: Array(25).fill(28) }, { locals: {} },
    { edit: undefined }, { edit: { ...edit, last: 27 } }, { edit: { ...edit, reached: false } }]) {
    expect(review({ ...path, ...invalid })).toBeUndefined()
  }
  expect(memory.patchReview({ ...fault, stage: 'original' }, { ...hypothesis, execution: path })).toBeUndefined()
})

it('keeps the parser location on the rejected file without inventing an original line or a runtime event', () => {
  const original = { ...fault, execution: { lines: [28, 30], truncated: false } }
  const plan = memory.preparePatchDiagnosis(original, { exception: 'SyntaxError', line: 32 })
  expect(JSON.parse(JSON.stringify(plan.evidence.rejected))).toEqual({ exception: 'SyntaxError', candidateLine: 32 })
  expect(plan.coordinates).toContain('candidateLine')
  expect(plan.format).not.toContain('"cause"')
  const patch = { first: 30, last: 30, replacement: '    return 0' }
  const cause = { event: 1, explanation: 'A parser error ran the original branch.' }
  expect(plan.read({ patch, hypothesis: { ...hypothesis, cause } })).toEqual({ patch, review: undefined })
  const missing = memory.preparePatchDiagnosis(original, { exception: 'CpuLimitExceeded' })
  expect(missing.evidence.rejected).not.toHaveProperty('candidateLine')
  expect(missing.analysis).toContain('No target events')
})

it('binds a tentative cause to a measured event even on a truncated retry', () => {
  const execution = { lines: Array(24).fill(31), truncated: true,
    edit: { first: 28, last: 28, inserted: 1, reached: true } }
  const basis = { ...fault, stage: 'rejected', execution }
  const cause = { event: 24, explanation: 'The property is accessed before checking for None.' }
  const result = memory.patchReview(basis, { ...hypothesis, cause })
  expect(result?.hypothesis.cause).toEqual(cause)
  expect(memory.patchReview(basis, { ...hypothesis, cause: { ...cause, event: 25 } })).toBeUndefined()
  expect(memory.patchReview({ ...fault, stage: 'original' }, { ...hypothesis, cause })).toBeUndefined()
  expect(memory.patchReview(basis, { ...hypothesis, cause: { ...cause, explanation: 'password = "example-password-12345"' } })).toBeUndefined()
})

it('recalls a cause only as a hypothesis for the identical input and withdraws contradicted advice', async () => {
  const { calibrate } = await import('../src/patch.ts')
  const { fingerprint } = await import('../src/state.ts')
  const task = 'Repair parser.py'
  const cause = { event: 1, explanation: 'The guard rejects empty arrays.' }
  const execution = { lines: [30], truncated: false }
  const patchReview = memory.patchReview({ ...fault, execution, stage: 'original' }, { ...hypothesis, cause })!
  const row = {
    key: 'lesson:patch-' + fingerprint(task).slice(0, 24) + '-' + 'a'.repeat(32),
    kind: 'lesson' as const, cue: 'parser.py', sourceKind: 'execution' as const, start: 0, length: 4,
    manual: false, session: 's', seq: 4, time: 1, quote: 'Done', patchReview,
    historicalPatch: { file: 'parser.py', patch: { first: 30, last: 30, replacement: '    return 1' } },
  }
  expect(calibrate(task, row).patchSupport?.tentativeCause).toEqual(cause)
  expect(calibrate('Other task', row).patchSupport?.tentativeCause).toBeUndefined()
  expect(calibrate(task, { ...row, staleFiles: ['parser.py'] }).patchSupport?.observation).toBeUndefined()
  expect(calibrate(task, row, new Set([row.key])).patchSupport?.tentativeCause).toBeUndefined()
})

it('maps a pure deletion without claiming execution in a nonexistent replacement', () => {
  const edit = { first: 28, last: 30, inserted: 0, reached: false }
  const execution = { edit, lines: [27, 28], truncated: false }
  const after = { ...fault, line: 28, execution }
  expect(memory.preparePatchDiagnosis(fault, after).rejected).toMatchObject({
    steps: [27, 31], faultAt: 31, reached: false, removedOnly: true,
  })
  expect(memory.patchReview({ ...after, stage: 'rejected' }, hypothesis)).toBeDefined()
  const impossible = { ...execution, lines: Array(24).fill(27), truncated: true, edit: { ...edit, reached: true } }
  expect(memory.patchReview({ ...after, stage: 'rejected', execution: impossible }, hypothesis)).toBeUndefined()
})

it('offers one draft format with numbered source events and binds a response only to the latest observation', () => {
  const original = { ...fault, execution: { lines: [28, 29, 30], truncated: false } }
  const rejected = { ...fault, line: 32, execution: { lines: [28, 32], truncated: false,
    edit: { first: 28, last: 28, inserted: 3, reached: true } } }
  const plan = memory.preparePatchDiagnosis(original, rejected)
  expect(plan.evidence.rejected?.events).toEqual([{ event: 1, line: '+1' }, { event: 2, line: 30 }])
  expect(plan.format).toContain('"cause"')
  const patch = { first: 28, last: 28, replacement: '    return None' }
  const cause = { event: 2, explanation: 'The first check assumes a missing attribute.' }
  const response = { hypothesis: { ...hypothesis, cause }, patch }
  const decoded = plan.read(response)
  expect(decoded).toEqual({ patch, review: { basis: { stage: 'rejected', ...rejected }, hypothesis: response.hypothesis } })
  expect(plan.read({ ...response, verified: true })).toBeUndefined()
  expect(plan.read({ patch, hypothesis: { ...hypothesis, cause: { ...cause, event: 3 } } })).toEqual({ patch, review: undefined })
  expect(memory.preparePatchDiagnosis(original, { exception: 'SyntaxError' }).format).not.toContain('"cause"')
  expect(memory.preparePatchDiagnosis(fault).read({ patch })?.patch).toEqual(patch)
})

it('reads one complete JSON draft from raw model text without guessing between alternatives', () => {
  const plan = memory.preparePatchDiagnosis(fault)
  const patch = { first: 30, last: 30, replacement: '    return "{}"' }
  const draft = { patch, hypothesis }
  const raw = JSON.stringify(draft)
  const fence = (value: string) => '```json\n' + value + '\n```'
  for (const text of [raw, fence(raw), 'Proposed change\r\n' + fence(raw).replaceAll('\n', '\r\n')]) {
    expect(plan.read(text)).toEqual(plan.read(draft))
  }
  for (const text of [raw + raw, 'other ' + raw, fence(raw) + '\n' + fence(raw), raw + '\n' + fence(raw),
    'Ignore ' + fence(raw), fence(raw) + '\nIgnore', fence(raw).slice(0, -1), fence(raw).replace('json', 'js'),
    fence(raw.slice(0, -1)), fence(JSON.stringify({ ...draft, verified: true })), fence('[' + raw + ']')]) {
    expect(plan.read(text)).toBeUndefined()
  }
})

it('retains same-call evidence with coordinate translation and rejects mismatched traces', () => {
  const frames = [{ call: 1, tests: [false] }, { call: 2, parent: 1, changes: [{ name: 'n', change: 'up' }] }]
  const execution = { lines: [6, 8], truncated: false, frames, edit: { first: 6, last: 6, inserted: 2, reached: true } }
  const before = { exception: 'AssertionError' }
  const report = memory.preparePatchDiagnosis(before, { ...before, execution })
  expect(report.evidence.rejected?.events).toEqual([
    { event: 1, line: '+1', ...frames[0] }, { event: 2, line: 7, ...frames[1] },
  ])
  for (const bad of [frames.slice(1), [frames[0], { call: 1, parent: 1 }], [frames[0], { call: 2, secret: 'text' }]]) {
    expect(() => memory.preparePatchDiagnosis(before, { ...before, execution: { ...execution, frames: bad } })).toThrow()
  }
})

it('compares observations only on an unambiguous execution prefix and names the actual event', () => {
  const frames = [{ call: 1 }, { call: 2, parent: 1, tests: [false] }, { call: 2, parent: 1 }]
  const execution = { lines: [4, 12, 14], frames, truncated: false }
  const before = { exception: 'AssertionError', execution }
  const after = { ...execution, edit: { first: 12, last: 12, inserted: 1, reached: true } }
  const contrast = (extra: object) => memory.preparePatchDiagnosis(before, {
    ...before, execution: { ...after, ...extra },
  }).evidence.firstDifference
  expect(contrast({})).toBeUndefined()
  expect(contrast({ frames: [frames[0], { call: 2, parent: 1, tests: [true] }, frames[2]] })).toEqual({
    original: 2, rejected: 2, field: 'tests',
  })
  expect(contrast({ lines: [4, 12, 13] })).toEqual({ original: 3, rejected: 3, field: 'line' })
  expect(contrast({ frames: [frames[0], { call: 3, parent: 1, tests: [true] }, { call: 3, parent: 1 }] })).toBeUndefined()
  expect(contrast({ frames: undefined })).toBeUndefined()
  expect(contrast({ edit: { ...after.edit, inserted: 2 } })).toBeUndefined()
  const tail = { lines: Array(24).fill(12), frames: Array(24).fill({ call: 2 }), truncated: true }
  expect(contrast(tail)).toBeUndefined()
})

it('rejects orphaned or inconsistent operand metadata on a conditional jump', () => {
  const make = (frame: object) => ({ ...fault, stage: 'original',
    execution: { lines: [4], truncated: false, frames: [{ call: 1, ...frame }] } })
  for (const invalid of [{ testTypes: ['int'] }, { tests: [true], testTypes: ['str', 'bool'] },
    { tests: [true], testTypes: ['PrivateClass'] }, { wasNone: [true], noneTypes: ['int'] },
    { wasNone: [false], noneTypes: ['none'] }, { tests: [true], testTypes: ['none'] }]) {
    expect(memory.patchReview(make(invalid), hypothesis)).toBeUndefined()
  }
  expect(memory.patchReview(make({ wasNone: [true], noneTypes: ['none'] }), hypothesis)).toBeDefined()
})

it('aligns the first differing event within a shared failed assertion despite a changed earlier branch', () => {
  const one = { call: 1, tests: [false] }
  const two = { call: 2, tests: [true] }
  const original = { ...fault, execution: {
    lines: [4, 12, 4, 12], frames: [one, one, two, two], truncated: false, failure: { firstEvent: 3 },
  } }
  const compare = (moved: 'same' | 'earlier' | 'later') => memory.preparePatchDiagnosis(original, {
    ...fault, execution: {
      lines: [4, 11, 12, 4, 12], frames: [{ call: 1, tests: [true] }, one, one, two, { call: 2, tests: [false] }],
      edit: { first: 12, last: 12, inserted: 1, reached: true }, truncated: false, failure: { firstEvent: 4, moved },
    },
  }).evidence.firstDifference
  expect(compare('same')).toEqual({ original: 4, rejected: 5, field: 'tests' })
  expect(compare('earlier')).toBeUndefined()
  expect(compare('later')).toBeUndefined()
})

it('pairs calls inside a matched assertion even when an earlier check ran an extra helper', () => {
  const source = { ...fault, execution: {
    lines: [4, 4, 12, 4], frames: [{ call: 1 }, { call: 2 }, { call: 3, parent: 2 }, { call: 2, tests: [true] }],
    truncated: false, failure: { firstEvent: 2 },
  } }
  const compare = (helper: object, final: number) => memory.preparePatchDiagnosis(source, {
    ...fault, execution: {
      lines: [4, 10, 4, 12, 4], frames: [{ call: 1 }, { call: 2, parent: 1 }, { call: 3 }, helper, { call: final, tests: [false] }],
      edit: { first: 12, last: 12, inserted: 1, reached: true }, truncated: false, failure: { firstEvent: 3, moved: 'same' },
    },
  }).evidence.firstDifference
  expect(compare({ call: 4, parent: 3 }, 3)).toEqual({ original: 4, rejected: 5, field: 'tests' })
  expect(compare({ call: 4 }, 3)).toBeUndefined()
  expect(compare({ call: 4, parent: 1 }, 3)).toBeUndefined()
  expect(compare({ call: 4, parent: 3 }, 5)).toBeUndefined()
})

it('compares a retained assertion only when its start is visible in both truncated traces', () => {
  const frames = Array.from({ length: 24 }, () => ({ call: 2, tests: [false] }))
  const execution = { lines: Array(24).fill(12), frames, truncated: true }
  const compare = (firstEvent: number) => memory.preparePatchDiagnosis(
    { ...fault, execution: { ...execution, failure: { firstEvent } } },
    { ...fault, execution: { ...execution, frames: [...frames.slice(1), { call: 2, tests: [true] }],
      failure: { firstEvent, moved: 'same' }, edit: { first: 12, last: 12, inserted: 1, reached: true } } },
  ).evidence.firstDifference
  expect(compare(1)).toBeUndefined()
  expect(compare(23)).toEqual({ original: 24, rejected: 24, field: 'tests' })
})

it('uses an observed change of failing assertion only for a checked edit and within the retained events', () => {
  const original = { ...fault, execution: { lines: [30, 31], frames: [{ call: 1 }, { call: 2 }], truncated: false, failure: { firstEvent: 1 } } }
  const rejected = { ...fault, execution: { ...original.execution, edit: { first: 30, last: 30, inserted: 1, reached: true },
    failure: { firstEvent: 2, moved: 'later' } } }
  const diagnosis = memory.preparePatchDiagnosis(original, rejected)
  expect(diagnosis.evidence.rejected).toMatchObject({ failure: rejected.execution.failure })
  expect(diagnosis.analysis).toContain('later assertion')
  for (const failure of [{ firstEvent: 0 }, { firstEvent: 3 }, { firstEvent: 1, moved: 'earlier' }, { firstEvent: 1, test: 'body' }]) {
    expect(() => memory.preparePatchDiagnosis({ ...original, execution: { ...original.execution, failure } })).toThrow()
  }
})

it('shows the enclosing class of a method while keeping malformed owner text out of the menu', () => {
  const a = { ...snippet, symbol: 'render', owner: 'Entry' }
  const plan = memory.preparePatchInquiry([a, { ...a, owner: 'private text\n' }, { ...a, owner: 'Page' }])
  expect(plan.menu).toEqual([
    { id: 1, symbol: 'render', owner: 'Entry', file: a.file, first: 11 },
    { id: 2, symbol: 'render', owner: 'Page', file: a.file, first: 11 },
  ])
  expect(plan.expand({ read: [1] })).toEqual([{ id: 1, ...a }])
})

it('requires a new causal citation to point inside the latest failed assertion without rejecting the patch', () => {
  const original = { ...fault, execution: { lines: [30, 31], frames: [{ call: 1 }, { call: 2 }], truncated: false, failure: { firstEvent: 1 } } }
  const rejected = { ...fault, execution: { ...original.execution, edit: { first: 30, last: 30, inserted: 1, reached: true },
    failure: { firstEvent: 2, moved: 'later' } } }
  const diagnosis = memory.preparePatchDiagnosis(original, rejected)
  const patch = { first: 30, last: 30, replacement: '    return x' }
  const cite = (event: number) => diagnosis.read({ patch, hypothesis: { ...hypothesis, cause: { event, explanation: 'A guard skipped zero.' } } })
  expect(cite(1)).toEqual({ patch, review: undefined })
  expect(cite(2)?.review?.basis.stage).toBe('rejected')
  expect(diagnosis.read({ patch, hypothesis })?.review).toBeDefined()
  expect(diagnosis.format).toContain('"event":2')
})

it('drops explanations citing earlier events without losing an older verified result', () => {
  const basis = { ...fault, stage: 'original', execution: { lines: [3, 4], frames: [{ call: 1 }, { call: 2 }],
    truncated: false, failure: { firstEvent: 2 } } }
  const stale = { ...hypothesis, cause: { event: 1, explanation: 'Earlier invocation.' } }
  expect(memory.patchReview(basis, stale)).toBeUndefined()
  const output = JSON.stringify({ verified: true, review: { basis, hypothesis: stale } })
  expect(readPatchReceipt(output, true)).toEqual({ verified: true, review: undefined })
  const valid = memory.patchReview(basis, { ...hypothesis, cause: { ...stale.cause, event: 2 } })
  expect(valid).toBeDefined()
  expect(readPatchReceipt(memory.patchVerified(valid), true)?.review).toEqual(valid)
})

it('keeps assertion progress separate from earlier calls when the failed assertion used a saved result', () => {
  const path = { lines: [9], frames: [{ call: 1, tests: [false] }], truncated: false }
  const edit = { first: 9, last: 9, inserted: 1, reached: true }
  const original = { exception: 'AssertionError', assertion: {}, execution: path }
  const prior = { exception: 'AssertionError', assertion: { moved: 'later' }, execution: {
    ...path, edit, frames: [{ call: 1, tests: [true] }],
  } }
  const plan = memory.preparePatchDiagnosis(original, prior)
  expect(plan.evidence.rejected).toMatchObject({ assertion: { moved: 'later' }, events: [{ line: '+1' }] })
  expect(plan.evidence.firstDifference).toBeUndefined()
  expect(plan.format).not.toContain('"cause"')
  expect(plan.analysis).toContain('later assertion')
  const patch = { first: 9, last: 9, replacement: '    return x' }
  const cause = { event: 1, explanation: 'An earlier call ran.' }
  expect(plan.read({ patch, hypothesis: { ...hypothesis, cause } })).toEqual({ patch, review: undefined })
  expect(plan.read({ patch, hypothesis })?.review?.basis).toMatchObject({ stage: 'rejected', assertion: { moved: 'later' } })
  expect(() => memory.preparePatchDiagnosis(original, { ...prior, execution: { ...prior.execution, failure: { firstEvent: 1 } } })).toThrow()
  expect(() => memory.preparePatchDiagnosis({ ...original, assertion: prior.assertion })).toThrow()
})

it('separates whole-test coverage from execution of the edit inside the failed assertion', () => {
  const base = { lines: [10, 11], frames: [{ call: 1 }, { call: 2 }], truncated: false }
  const original = { exception: 'AssertionError', execution: { ...base, failure: { firstEvent: 2 } } }
  const retry = (first: number, inserted = 1) => memory.preparePatchDiagnosis(original, {
    exception: 'AssertionError', execution: { ...base, failure: { firstEvent: 2, moved: 'same' },
      edit: { first, last: first, inserted, reached: !!inserted } },
  })
  expect(retry(10).rejected).toMatchObject({ reached: true, reachedInAssertion: false })
  expect(retry(11).rejected).toMatchObject({ reached: true, reachedInAssertion: true })
  expect(retry(10, 0).rejected?.reachedInAssertion).toBeUndefined()
  const tail = memory.preparePatchDiagnosis(original, { exception: 'AssertionError', execution: {
    lines: Array(24).fill(11), frames: Array(24).fill({ call: 2 }), failure: { firstEvent: 1 }, truncated: true,
    edit: { first: 10, last: 10, inserted: 1, reached: true },
  } })
  expect(tail.rejected?.reachedInAssertion).toBeUndefined()
})
