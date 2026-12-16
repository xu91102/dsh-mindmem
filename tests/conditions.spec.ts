import { expect, it } from 'vitest'
import { assess, checkConditions, type Evidence } from '../src/reasoner.ts'
import { render } from '../src/index.ts'

const entry: Evidence = {
  key: 'lesson:publish', session: 'release', seq: 3, time: 1, start: 0, length: 7, kind: 'lesson',
  sourceKind: 'execution', verifiedCommand: 'build --old', cue: 'deployment', quote: 'staging',
}
const match = { mode: 'reuse' as const, current: 'preview', condition: 'staging' }

it('requires two exact excerpts and rejects ambiguous references', async () => {
  const choose = (matches: unknown[]) => checkConditions('Use preview', [entry], async () => ({ matches }))
  const valid = { id: 0, ...match }
  expect((await choose([valid])).get(entry.key)).toEqual(match)
  for (const invalid of [{ ...valid, id: 1 }, { ...valid, condition: 'stage' }, { ...valid, command: 'run' },
    { ...valid, mode: 'execute' }, { ...valid, current: 'release' }]) {
    expect((await choose([invalid])).size).toBe(0)
  }
  const other = { ...entry, key: 'lesson:second' }
  expect((await checkConditions('preview', [entry, other], async () => ({ matches: [valid, valid] }))).size).toBe(0)
})

it.each([
  { relatedProject: true as const },
  { staleFiles: ['config.ini'] },
  { filesUnverified: true as const },
  { feedback: { failureCount: 1, successCount: 0, lastAttemptAt: 5, needsReview: true } },
])('keeps risky methods provisional even if the model requests reuse for %o', flags => {
  const result = assess({ ...entry, ...flags }, match)
  expect(result.applicability?.mode).toBe('adapt')
  expect(render([result], 4096)).not.toContain('"verifiedCommand"')
  expect(render([result], 120)).toBeUndefined()
})
