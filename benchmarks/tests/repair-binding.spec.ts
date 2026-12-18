import { expect, it } from 'vitest'

it('binds the published experiment to the private regression and exact source with no test text in receipts', async () => {
  const { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { bindCheck, checkedCandidate } = await import('../fidelity/repair/observed/binding.ts')
  const { digest } = await import('../../plugins/mindmem/check.ts')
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
