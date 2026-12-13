/** Rank the same raw turns with the OSS SDK, retaining one source ID per turn. */
import assert from 'node:assert/strict'
import { openStore } from './client.ts'

export async function prepare<T extends { quote: string }>(entries: T[], port: number) {
  const db = openStore(port)
  const originals = new Map<string, T>()
  for (const item of entries) {
    const added = await db.add(item.quote, { userId: 'conversation', infer: false })
    assert.equal(added.results.length, 1)
    const hit = added.results[0]!
    assert.equal(hit.memory, item.quote)
    assert(!originals.has(hit.id))
    originals.set(hit.id, item)
  }
  return async (query: string, limit: number) => {
    const result = await db.search(query, { filters: { user_id: 'conversation' }, topK: limit })
    return result.results.map(hit => {
      const original = originals.get(hit.id)
      assert(original && hit.memory === original.quote)
      return original
    })
  }
}
