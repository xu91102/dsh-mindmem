import { describe, expect, it } from 'vitest'
import { Replay } from '../research/fidelity/repair/replay.ts'

describe('private execution evidence replay', () => {
  const a = { verdict: 'failed', fault: { line: 4, execution: { lines: [1, 4] } } }
  const b = { verdict: 'failed', fault: { line: 4, execution: { lines: [2, 4] } } }
  it('requires each observed trace and caches only exact matches', () => {
    const cache = new Replay<typeof a>(3)
    let runs = 0
    function run() { return ++runs === 2 ? b : a }
    expect(cache.match('x', b, run)).toEqual(b)
    expect(cache.match('x', a, run)).toEqual(a)
    expect(runs).toBe(2)
    expect(cache.size).toBe(1)
  })
  it('stops immediately on a changed verdict or comparison and rejects missing paths', () => {
    for (const changed of [{ ...a, verdict: 'passed' }, { ...a, fault: { ...a.fault, line: 9 } }]) {
      let runs = 0
      expect(() => new Replay<typeof a>(3).match('x', a, () => ++runs === 1 ? changed : a)).toThrow()
      expect(runs).toBe(1)
    }
    expect(() => new Replay<typeof a>(3).match('x', b, () => a)).toThrow()
  })
})

it('keeps a gateway outage in the ledger only in the opted-in local comparison', async () => {
  const { vi } = await import('vitest')
  const { metered } = await import('../research/fidelity/compare.ts')
  vi.stubEnv('MINDMEM_SYNTHETIC_LIVE', 'yes')
  vi.stubEnv('MINDMEM_LOCAL_GATEWAY', 'yes')
  vi.stubEnv('MINDMEM_REPAIR_COHORT', 'path')
  vi.stubEnv('MINDMEM_REPAIR_LIVE', 'yes')
  vi.stubEnv('MAGPIE_GATEWAY_KEY', '')
  const transport = vi.fn(async () => new Response('', { status: 502 }))
  vi.stubGlobal('fetch', transport)
  const strict = metered(':memory:')
  const study = metered(':memory:', true)
  try {
    await expect(strict.send([])).rejects.toThrow('HTTP 502')
    expect(() => strict.check()).toThrow('HTTP 502')
    const result = await study.send([])
    expect(result).toMatchObject({ content: '', cost: { unavailable: 'gateway', input: 0, output: 0 } })
    const timedOut = AbortSignal.abort()
    transport.mockRejectedValueOnce(timedOut.reason)
    expect((await study.send([], 1024, timedOut)).cost.unavailable).toBe('timeout')
    study.check()
    expect(study.costs).toHaveLength(2)
    transport.mockResolvedValueOnce(new Response('', { status: 401 }))
    await expect(study.send([])).rejects.toThrow('HTTP 401')
    expect(transport).toHaveBeenCalledTimes(4)
  } finally {
    strict.close()
    study.close()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  }
})

it('pairs a measured cold rejection only when the explicit retry input is provably empty', async () => {
  const { createHash } = await import('node:crypto')
  const { coldAttempts } = await import('../research/fidelity/repair/replay.ts')
  const empty = { chars: 0, digest: createHash('sha256').update('').digest('hex') }
  const first = { verdict: 'regression failed', context: { evidence: 'original' } }
  const last = { verdict: 'passed', context: { evidence: 'measured' } }
  const logged = { ...last, context: { ...last.context, retry: empty } }
  const raw = [first, logged]
  expect(coldAttempts(raw)).toEqual([first, last])
  expect(raw[1]).toEqual(logged)
  expect(coldAttempts([first, { ...logged, verdict: 'syntax error' }])).not.toEqual([first, last])
  expect(coldAttempts([first, { ...logged, context: { ...logged.context, evidence: 'changed' } }])).not.toEqual([first, last])
  expect(() => coldAttempts([logged])).toThrow()
  for (const retry of [{ ...empty, chars: 1 }, { ...empty, digest: '1'.repeat(64) }]) {
    expect(() => coldAttempts([first, { ...logged, context: { ...last.context, retry } }])).toThrow()
  }
})

it('checks the completion limit and counts reasoning inside the same budget', async () => {
  const { checkCompletion } = await import('../research/fidelity/repair/replay.ts')
  expect(() => checkCompletion({ output: 4096, reasoning: 4096 })).not.toThrow()
  expect(() => checkCompletion({ output: 1 })).not.toThrow()
  expect(() => checkCompletion({ output: 4097 })).toThrow()
  expect(() => checkCompletion({ output: 10, reasoning: 11 })).toThrow()
})
