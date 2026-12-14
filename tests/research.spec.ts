import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

it.each(['scorecard.ts', 'v3-scorecard.ts', 'v4/verify.mjs'])(
  'requires an explicit local result path for %s', script => {
    const path = fileURLToPath(new URL('../research/' + script, import.meta.url))
    const result = spawnSync(process.execPath, [path], { encoding: 'utf8' })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Usage:')
    expect(result.stdout).toBe('')
  },
)

it.each([
  ['blind-scorecard.ts', 'long'],
  ['evidence-scorecard.ts', 'locomo', 'long'],
  ['local-scorecard.ts', 'long'],
])('rejects missing result directories before loading datasets in %s', (script, ...args) => {
  const path = fileURLToPath(new URL('../research/' + script, import.meta.url))
  const result = spawnSync(process.execPath, [path, ...args], { encoding: 'utf8' })
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('Usage:')
})
