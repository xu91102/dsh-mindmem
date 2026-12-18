import { expect, it, vi } from 'vitest'
import { calibrate, shortlist, counterexamples, chooseRetention, rejectedEdit } from '../src/patch.ts'
import type { Evidence } from '../src/reasoner.ts'
import { patchVerified, readPatchReceipt, removedBlock, locateBlock } from '../src/repair.ts'

const edit = { file: 'subject.py', patch: { first: 12, last: 13, replacement: '    return value.strip()' } }
const rejected: Evidence = {
  key: 'lesson:rejected-earlier', session: 'oneshot', seq: 2, time: 1, start: 0, length: 6,
  kind: 'lesson', sourceKind: 'execution', cue: edit.file, quote: 'Failed', sameCheck: true,
  rejectedEdits: [{ ...edit, reason: 'regression' }],
}
const pass: Evidence = { ...rejected, key: 'lesson:patch-earlier', rejectedEdits: undefined, historicalPatch: edit,
  patchReview: { basis: { stage: 'original', exception: 'AssertionError' },
    hypothesis: { wrongAssumption: 'Already clean', appliesWhen: 'Outer whitespace is allowed.' } } }

it('offers a rephrased request with the same verified regression to the actor, including counterexamples', async () => {
  const ask = vi.fn(async (_prompt: string, _data: string) => ({ picks: [2] }))
  const read = (rows: Evidence[], n = 8) => shortlist('Remove padding', rows, n, undefined, ask, 4096)
  expect(await read([pass, rejected])).toEqual([pass, rejected])
  expect(ask).not.toHaveBeenCalled()
  expect(await read([pass, rejected], 1)).toEqual([rejected])
  expect(JSON.parse(ask.mock.calls[0]![1]!).menu[1].support).toMatchObject({ sameCheck: true, sameRequest: false, failures: 1 })
  expect(calibrate('Remove padding', pass).patchSupport?.tentativeCondition).toBe('Outer whitespace is allowed.')
  for (const row of [{ sameCheck: undefined }, { sameCheck: false }, { staleFiles: ['subject.py'] }]) {
    expect(await read([{ ...rejected, ...row }])).toEqual([])
    expect(calibrate('Remove padding', { ...pass, ...row }).patchSupport?.tentativeCondition).toBeUndefined()
  }
})

it('locates an exact removed block on moved lines inside the visible window without returning source text', () => {
  const original = [[11, 'def f(value):'], [12, '    value = value.lstrip()'], [13, '    return value']] as const
  const digest = removedBlock(original, edit.patch)
  expect(digest).toMatch(/^[a-f0-9]{64}$/)
  const shifted = original.map(([n, line]) => [n + 6, line] as const)
  expect(locateBlock(shifted, edit.patch, digest!)).toEqual({ first: 18, last: 19 })
  expect(locateBlock([...original, ...shifted], edit.patch, digest!)).toBeUndefined()
  expect(locateBlock(shifted.slice(0, 2), edit.patch, digest!)).toBeUndefined()
  expect(locateBlock([[1, original[1][1]], [3, original[2][1]]], edit.patch, digest!)).toBeUndefined()
  expect(locateBlock([[1, original[1][1]], [2, original[2][1] + ' ']], edit.patch, digest!)).toBeUndefined()
  expect(removedBlock(original.slice(0, 2), edit.patch)).toBeUndefined()
  const logged = patchVerified(undefined, 'a'.repeat(64), 'b'.repeat(64), undefined, digest)
  expect(readPatchReceipt(logged)).toMatchObject({ verified: true, removed: digest })
  expect(logged).not.toContain('value')
  expect(readPatchReceipt(JSON.stringify({ verified: true, removed: digest }))).toBeUndefined()
})

it('binds the published experiment to the private regression and exact source with no test text in receipts', async () => {
  const { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { bindCheck, checkedCandidate } = await import('../research/fidelity/repair/observed/binding.ts')
  const { digest } = await import('../plugins/mindmem/check.ts')
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'mindmem-binding-')))
  try {
    const root = join(home, 'project')
    mkdirSync(root)
    const code = 'def clean(text):\n    return text\n'
    const profile = { root, file: 'subject.py', line: 2, test: 'assert clean(" y ") == "y"', python: process.execPath }
    writeFileSync(join(root, profile.file), code)
    const path = join(home, 'check.json')
    const a = bindCheck(path, profile, code)
    expect(a.content).toBe(digest(code))
    expect(JSON.stringify(a)).not.toContain('clean')
    expect(bindCheck(path, { ...profile, test: 'assert False' }, code).check).not.toBe(a.check)
    expect(() => bindCheck(path, profile, code + '# changed')).toThrow()
    expect(checkedCandidate(code, { first: 2, last: 2, replacement: '    return text.strip()' }))
      .toBe(digest(code.replace('return text', 'return text.strip()')))
    expect(checkedCandidate('one\ntwo', { first: 1, last: 1, replacement: '' })).toBe(digest('two\n'))
  } finally { rmSync(home, { recursive: true, force: true }) }
})

it('shows the rejected retry during retention and counts both checks without assigning the first result to it', async () => {
  const retry = { ...edit, patch: { ...edit.patch, replacement: '    return value.upper()' }, reason: 'syntax' as const }
  const combined = { ...rejected, retryKey: 'lesson:patch-next', rejectedEdits: [...rejected.rejectedEdits!, retry] }
  const ask = vi.fn(async (_s: string, _t: string) => ({ decision: 'remember', keep: [1] }))
  await chooseRetention('Repair', [combined], ask)
  expect(JSON.parse(ask.mock.calls[0]![1]).checkedEdits[0]).toMatchObject({ rejected: rejected.rejectedEdits![0], retry })
  expect(calibrate('Repair', combined).patchSupport).toMatchObject({ passes: 0, failures: 2 })
  expect(counterexamples([combined])).toEqual(new Set(['lesson:patch-earlier', 'lesson:patch-next']))
})

it('keeps both complete counterexamples when long traces exceed the context budget, never cutting a replacement', async () => {
  const { render } = await import('../src/index.ts')
  const execution = {
    lines: Array(24).fill(12), truncated: true, failure: { firstEvent: 24, moved: 'later' as const },
    edit: { first: 12, last: 13, inserted: 1, reached: true },
    frames: Array.from({ length: 24 }, (_, i) => ({ call: i + 1, tests: [false], testTypes: ['str' as const],
      changes: [{ name: 'padding', change: 'longer' as const }] })),
  }
  const attempts = ['first', 'second'].map((name, i) => ({
    ...edit, patch: { ...edit.patch, replacement: '    return ' + name }, reason: 'regression' as const,
    observedFailure: { exception: 'AssertionError' as const, execution: { ...execution, failure: {
      firstEvent: 24, moved: i ? 'same' as const : 'later' as const,
    } } },
  }))
  const row = calibrate('Review', { ...rejected, rejectedEdits: attempts, patchReview: {
    basis: { stage: 'rejected', exception: 'AssertionError', execution }, hypothesis: pass.patchReview!.hypothesis,
  } })
  const read = render([row], 3200)
  expect(read).toBeDefined()
  expect(Buffer.byteLength(read!)).toBeLessThanOrEqual(3200)
  const compact = JSON.parse(read!.split('\n')[1]!)
  expect(compact.rejectedEdits).toMatchObject(attempts.map(({ patch, observedFailure }) => ({
    patch, reason: 'regression', observedFailure: { exception: 'AssertionError',
      summary: { moved: observedFailure.execution.failure.moved, branches: [{ type: 'str', truthy: false }] } },
  })))
  expect(read).not.toContain('padding')
  expect(render([row], 32000)).toContain('padding')
  expect(render([row], 3200, true)).toBeUndefined()
  expect(render([row], 160)).toBeUndefined()
})

it('accepts only parser evidence for a syntax rejection and binds the diagnosis to its candidate line', () => {
  const fault = { exception: 'SyntaxError', line: 12 } as const
  const first = rejectedEdit(edit, 'syntax', fault)
  expect(first.observedFailure).toEqual(fault)
  expect(rejectedEdit(edit, 'syntax', { exception: 'SyntaxError' }).observedFailure).toEqual({ exception: 'SyntaxError' })
  for (const invalid of [{ exception: 'TypeError' as const }, { ...fault, line: 0 }, { ...fault, member: 'strip' },
    { ...fault, execution: { lines: [12], truncated: false, edit: { first: 12, last: 13, inserted: 1, reached: true } } }]) {
    expect(rejectedEdit(edit, 'syntax', invalid)).not.toHaveProperty('observedFailure')
  }
  expect(rejectedEdit(edit, 'policy', fault)).not.toHaveProperty('observedFailure')
  const mismatch = calibrate('Trim input', { ...rejected, rejectedEdits: [first, rejected.rejectedEdits![0]!],
    patchReview: { basis: { stage: 'rejected', ...fault, line: 13 }, hypothesis: pass.patchReview!.hypothesis } })
  expect(mismatch.patchSupport).not.toHaveProperty('tentativeMistake')
})

it('shows a diagnosed counterexample as a tentative mistake, scoped to its measured failure', () => {
  const basis = { stage: 'rejected', exception: 'TypeError' } as const
  const counterexample: Evidence = {
    ...rejected, patchReview: { basis, hypothesis: { wrongAssumption: 'All values support strip.', appliesWhen: 'Never trust this condition.' } },
    rejectedEdits: [{ ...rejected.rejectedEdits![0]!, observedFailure: { exception: 'TypeError' } }, rejected.rejectedEdits![0]!],
  }
  const support = calibrate('Trim input', counterexample).patchSupport!
  expect(support).toMatchObject({ tentativeMistake: 'All values support strip.', failures: 2, passes: 0 })
  expect(support.tentativeCondition).toBeUndefined()
  for (const override of [{ staleFiles: ['subject.py'] }, { sameCheck: false }, { sameCheck: undefined },
    { patchReview: pass.patchReview }, { rejectedEdits: rejected.rejectedEdits }]) {
    expect(calibrate('Trim input', { ...counterexample, ...override }).patchSupport).not.toHaveProperty('tentativeMistake')
  }
})
