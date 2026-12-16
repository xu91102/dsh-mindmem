import { expect, it } from 'vitest'
import * as memory from '../src/index.ts'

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
