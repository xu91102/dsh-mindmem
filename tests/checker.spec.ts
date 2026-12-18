import { expect, it, onTestFinished } from 'vitest'
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { digest, runCheck, loadProfile } from '../plugins/mindmem/check.ts'
import { diagnostic } from '../src/investigation.ts'

function setup() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'mindmem-runner-')))
  onTestFinished(() => rmSync(home, { force: true, recursive: true }))
  const root = join(home, 'app')
  mkdirSync(root)
  const path = join(home, 'profile.json')
  const code = 'def normalize(x):\n    if x:\n        return x.strip()\n    return None\n'
  const subject = join(root, 'subject.py')
  writeFileSync(subject, code)
  const settings = { root, python: process.env.MINDMEM_TEST_PYTHON ?? '/usr/bin/python3', file: 'subject.py', line: 2,
    test: "from subject import normalize\nassert normalize(None) is None\nassert normalize('') == ''\nassert normalize(' x ')=='x'" }
  writeFileSync(path, JSON.stringify(settings), { mode: 0o600 })
  return { root, path, subject, settings, code }
}

it('refuses project settings, different roots, insecure permissions and symlinks', async () => {
  const { root, path, settings, subject } = setup()
  const inside = join(root, 'profile.json')
  writeFileSync(inside, JSON.stringify(settings), { mode: 0o600 })
  expect(() => loadProfile(inside, root)).toThrow()
  expect(() => loadProfile(path, tmpdir())).toThrow()
  const profile = loadProfile(path, root)
  if (process.platform !== 'win32') {
    chmodSync(path, 0o644)
    expect(() => loadProfile(path, root)).toThrow()
    rmSync(subject)
    symlinkSync(path, subject)
    await expect(runCheck(profile)).rejects.toThrow()
  }
})

it('requires explicit, disjoint source roots and external profile paths', () => {
  const { path, root, settings } = setup()
  const other = setup()
  const link = { root: other.root, profile: other.path }
  const load = (learnFrom: unknown) => {
    writeFileSync(path, JSON.stringify({ ...settings, learnFrom }))
    return loadProfile(path, root)
  }
  expect(load([link]).learnFrom).toEqual([link])
  for (const invalid of ['all', [null], [link, link], [{ ...link, root }], [{ ...link, root: join(root, 'nested') }],
    [{ ...link, profile: 'relative' }], [{ ...link, profile: join(root, 'inside') }], [{ ...link, profile: join(other.root, 'inside') }]]) {
    expect(() => load(invalid)).toThrow()
  }
})

it.skipIf(process.platform !== 'darwin' || !process.env.MINDMEM_TEST_PYTHON)('checks pristine, rejected and passing edits on copies without exposing test output', async () => {
  const { path, root, subject, code } = setup()
  const profile = loadProfile(path, root)
  const initial = await runCheck(profile)
  expect(diagnostic.parse(initial.initial).execution?.frames?.length).toBeGreaterThan(1)
  expect(JSON.stringify(initial)).not.toContain('assert normalize')
  const run = (replacement: string) => runCheck(profile, { first: 2, last: 2, replacement })
  const miss = await run('    if x and x.strip():')
  expect(miss.reason).toBe('regression')
  expect(diagnostic.parse(miss.fault).execution?.edit?.reached).toBe(true)
  const content = digest(code.replace('if x:', 'if x is not None:'))
  expect(await run('    if x is not None:')).toMatchObject({ verified: true, candidate: content })
  const block = code.split('\n').slice(1, 3).join('\n').replace('if x:', 'if x is not None:')
  expect(await runCheck(profile, { first: 2, last: 3, replacement: block })).toMatchObject({ verified: true, candidate: content })
  expect(miss).not.toMatchObject({ candidate: content })
  const syntax = await run("    x = 'PRIVATE_MARKER'\n    if x is :")
  expect(syntax.reason).toBe('syntax')
  expect(syntax.fault).toEqual({ exception: 'SyntaxError', line: 3 })
  expect(syntax).not.toHaveProperty('candidate')
  expect(JSON.stringify(syntax)).not.toContain('PRIVATE_MARKER')
  expect((await run('    if print("passed"):')).reason).toBe('policy')
  expect(readFileSync(subject, 'utf8')).toBe(code)
  await expect(runCheck({ ...profile, test: 'assert True' })).rejects.toThrow()
  await expect(runCheck({ ...profile, test: 'raise RuntimeError()' })).rejects.toThrow()
})

it.skipIf(process.platform !== 'darwin' || !process.env.MINDMEM_TEST_PYTHON)('expands approved definitions, distinguishes None checks and rejects a printed verdict', async () => {
  const { root, path, subject, code } = setup()
  const settings = loadProfile(path, root)
  const helper = '\n'.repeat(52) + 'def trim(x):\n    return x.strip()\n'
  writeFileSync(subject, code.replace('if x:', 'if x is not None and x:').replace('x.strip()', 'trim(x)') + helper)
  const result = await runCheck(settings)
  expect(result.excerpts).toContainEqual(expect.objectContaining({ symbol: 'trim' }))
  const frames = diagnostic.parse(result.initial).execution?.frames
  expect(frames?.flatMap(f => f.wasNone ?? [])).toEqual([true, false])
  writeFileSync(subject, 'import sys\n' + code)
  await expect(runCheck({ ...settings, line: 3 }, {
    first: 3, last: 4, replacement: '    sys.stdout.write("passed\\n")\n    raise SystemExit(0)',
  })).rejects.toThrow()
})

it.skipIf(process.platform !== 'darwin' || !process.env.MINDMEM_TEST_PYTHON)(
  'pairs direct conditional operand types with their own invocations without exposing operand values', async () => {
    const { root, path, subject } = setup()
    const profile = { ...loadProfile(path, root), test: "from subject import normalize\nassert normalize(0) == 1\nassert normalize(False) == 2" }
    writeFileSync(subject, 'def normalize(x):\n    if x:\n        return 1\n    return 2\n')
    const result = await runCheck(profile, { first: 2, last: 2, replacement: '    if x is not None:' })
    const before = diagnostic.parse(result.initial).execution!.frames!
    const after = diagnostic.parse(result.fault).execution!.frames!
    expect(before[0]).toEqual({ call: 1, tests: [false], testTypes: ['int'] })
    expect(after.filter(f => f.wasNone)).toEqual([
      { call: 1, wasNone: [false], noneTypes: ['int'] },
      { call: 2, wasNone: [false], noneTypes: ['bool'] },
    ])
    writeFileSync(subject, 'def normalize(x):\n    if str(x):\n        return 1\n    return 2\n')
    const indirect = await runCheck({ ...profile, test: "from subject import normalize\nassert normalize('PRIVATE_MARKER') == 2" })
    const first = diagnostic.parse(indirect.initial).execution!.frames![0]
    expect(first).toMatchObject({ tests: [true] })
    expect(first).not.toHaveProperty('testTypes')
    expect(JSON.stringify(indirect.initial)).not.toContain('PRIVATE_MARKER')
  })

it.skipIf(process.platform !== 'darwin' || !process.env.MINDMEM_TEST_PYTHON)(
  'marks the failing assertion events and reports a moved failure without disclosing the test', async () => {
    const { root, path, subject } = setup()
    const profile = { ...loadProfile(path, root), test: [
      'from subject import normalize', "assert normalize('PRIVATE_MARKER') == 1", 'assert normalize(0) == 1',
      'assert (', '    normalize(False) == 2', ')',
    ].join('\n') }
    writeFileSync(subject, 'def normalize(x):\n    if x:\n        return 1\n    return 2\n')
    const check = (replacement: string) => runCheck(profile, { first: 2, last: 2, replacement })
    const later = await check('    if x is not None:')
    expect(later.initial).toMatchObject({ execution: { failure: { firstEvent: 3 } } })
    expect(later.fault).toMatchObject({ execution: { failure: { firstEvent: 5, moved: 'later' } } })
    const after = diagnostic.parse(later.fault).execution!
    expect(after.frames?.[4]).toMatchObject({ call: 3, noneTypes: ['bool'] })
    expect(JSON.stringify(later)).not.toMatch(/PRIVATE_MARKER|assert normalize|assertionIndex/u)
    expect((await check('    if bool(x):')).fault).toMatchObject({ execution: { failure: { moved: 'same' } } })
    expect((await check('    if not x:')).fault).toMatchObject({ execution: { failure: { moved: 'earlier' } } })
    for (const test of ['saved = normalize(0)\nassert saved == 1', 'assert normalize(1) == 1; assert normalize(0) == 1',
      'for x in [1, 0]:\n    assert normalize(x) == 1']) {
      const result = await runCheck({ ...profile, test: 'from subject import normalize\n' + test })
      expect(diagnostic.parse(result.initial).execution).not.toHaveProperty('failure')
    }
  })

it.skipIf(process.platform !== 'darwin' || !process.env.MINDMEM_TEST_PYTHON)(
  'rejects edits exhausting CPU in both runs without inventing an exception location or executing a second draft', async () => {
    const { root, path, subject, code } = setup()
    const result = await runCheck(loadProfile(path, root), { first: 2, last: 3, replacement: '    while True:\n        pass' })
    expect(result).toMatchObject({ reason: 'regression', candidate: expect.any(String) })
    expect(result.verified).toBeUndefined()
    expect(diagnostic.parse(result.fault)).toEqual({ exception: 'CpuLimitExceeded' })
    expect(readFileSync(subject, 'utf8')).toBe(code)
  }, 25_000)

it.skipIf(process.platform !== 'darwin' || !process.env.MINDMEM_TEST_PYTHON)(
  'keeps module helpers available when many neighboring classes share a method name', async () => {
    const { root, path, subject, code } = setup()
    const classes = Array.from({ length: 38 }, (_, i) =>
      'class Entry' + i + ':\n    def normalize(self, x):\n        return x\n')
    writeFileSync(subject, code + '\n'.repeat(30) + classes.join('\n') + '\ndef convert_text(x):\n    return str(x)\n')
    const result = await runCheck(loadProfile(path, root))
    expect(result.excerpts).toHaveLength(24)
    expect(result.excerpts).toContainEqual(expect.objectContaining({ symbol: 'convert_text' }))
    expect(result.excerpts).toContainEqual(expect.objectContaining({ symbol: 'normalize', owner: 'Entry0' }))
  })
