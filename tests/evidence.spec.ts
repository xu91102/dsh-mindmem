import { expect, it, vi } from 'vitest'
import { refine } from '../src/evidence.ts'

const records = ['One', 'Two', 'Three', 'Four'].map((quote, i) => ({
  quote, session: 'private-session', key: 'private-key-' + i,
}))

it('promotes only original sources, then fills the remaining slots in local order', async () => {
  const ask = vi.fn(async (_system: string, frame: string) => {
    const parsed = JSON.parse(frame)
    expect(parsed.task).toBe('history?')
    expect(frame).not.toContain('private-')
    expect(parsed.turns).toHaveLength(4)
    return { ids: [4, 4] }
  })
  const result = await refine('history?', records, 2, 4096, ask)
  expect(result).toEqual([records[3], records[0]])
  expect(ask).toHaveBeenCalledTimes(1)
})

it('avoids a second pass if all quotes fit or the request exceeds its byte budget', async () => {
  const ask = vi.fn()
  expect(await refine('task', records, 4, 4096, ask)).toEqual(records)
  expect(await refine('task', records, 2, 1, ask)).toEqual(records.slice(0, 2))
  expect(ask).not.toHaveBeenCalled()
})

it.each([[0], [5], [1.5], ['1'], [-1]])('rejects unknown or malformed references %j', async id => {
  await expect(refine('task', records, 2, 4096, async () => ({ ids: [2, id] }))).rejects.toThrow()
})

it('expands a compact shortlist with the strongest remaining original turns', async () => {
  const { widen } = await import('../src/evidence.ts')
  expect(widen([records[1]!, records[2]!], records, 3)).toEqual([records[1], records[2], records[0]])
})
