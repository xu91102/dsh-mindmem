/** Run the historical tests before any model request, once per candidate in a fresh copy. */
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { revision, root, type Task } from './protocol.ts'

const report = z.object({
  success: z.boolean(),
  testResults: z.tuple([z.object({ assertionResults: z.array(z.object({
    status: z.enum(['skipped', 'passed', 'failed']), fullName: z.string(), failureMessages: z.array(z.string()),
  })) })]),
})

/** Reject incomplete suites, collection errors, crashes and timeouts as invalid measurements. */
export function assertions(raw: unknown, exit: number | null) {
  const result = report.parse(raw)
  const active = result.testResults[0].assertionResults.filter(test => test.status !== 'skipped')
  assert(active.length > 0, 'No matching tests')
  const failed = active.filter(test => test.status === 'failed')
  assert(failed.every(test => test.failureMessages.length > 0
    && test.failureMessages.every(message => message.startsWith('AssertionError:'))),
    'Expected behavioral assertion failures only')
  assert.equal(result.success, failed.length === 0)
  assert.equal(exit, result.success ? 0 : 1)
  return { passed: result.success, names: active.map(test => test.fullName) }
}

/** Only checked-in inputs and fixed source mutations reach the isolated Vitest child. */
export function grade(tasks: Task[]) {
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot }
  const archive = execFileSync('git', ['--no-replace-objects', 'archive', revision, 'package.json', 'src',
    'plugins/mindmem', 'research/scenarios.ts', 'research/automatic.ts', 'research/v8/panel.ts', 'tests/fixtures',
    'tests/memory.spec.ts', 'tests/plugins.spec.ts', 'tests/semantic.spec.ts'], { cwd: root, env })
  return tasks.map(task => {
    let names: string[] | undefined
    const passed = task.options.map(line => {
      const cwd = mkdtempSync(join(tmpdir(), 'mindmem-variant-'))
      try {
        execFileSync('tar', ['-xf', '-'], { cwd, env, input: archive })
        symlinkSync(join(root, 'node_modules'), join(cwd, 'node_modules'), 'junction')
        const path = join(cwd, task.path)
        const rows = readFileSync(path, 'utf8').split('\n')
        const original = rows[task.line - 1]!.trim()
        rows[task.line - 1] = rows[task.line - 1]!.replace(original, line)
        writeFileSync(path, rows.join('\n'))
        const file = join(cwd, 'report.json')
        const child = spawnSync(process.execPath, [join(root, 'node_modules/vitest/vitest.mjs'), 'run',
          'tests/' + task.test + '.spec.ts', '-t', task.filter, '--no-cache', '--reporter=json', '--outputFile', file],
        { cwd, env: { ...env, HOME: cwd, USERPROFILE: cwd, TMPDIR: cwd, TEMP: cwd, TMP: cwd }, timeout: 60000 })
        if (child.error) throw child.error
        const result = assertions(JSON.parse(readFileSync(file, 'utf8')), child.status)
        names ??= result.names
        assert.deepEqual(result.names, names)
        assert.equal(result.passed, line === original, 'Check ' + task.path + ' line ' + task.line)
        return result.passed
      } finally { rmSync(cwd, { recursive: true, force: true }) }
    })
    assert.equal(passed.filter(Boolean).length, 1)
    return passed
  })
}
