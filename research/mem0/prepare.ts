/** Isolate the Mem0 SDK from the reader, credentials and user data. Only synthetic quotes reach loopback. */
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { panel, scenario, variants } from '../scenarios.ts'

const file = resolve(process.argv[2]!)
const port = Number(process.argv[3])
const { openStore } = await import('./client.ts')
const cases = []
for (const row of panel) for (const variant of variants) {
  const { setup, distractor, prompt } = scenario(row, variant)
  const scope = variant === 'cross' ? 'beta' : 'alpha'
  const db = openStore(port)
  const ids = new Map<string, string>()
  if (variant !== 'disabled') for (const command of [...setup, distractor]) {
    const [action, key, ...rest] = command.split(' ')
    assert(key)
    const quote = rest.join(' ')
    const id = ids.get(key)
    if (action === 'forget') {
      assert(id)
      await db.delete(id)
    } else if (id) {
      await db.update(id, { text: quote })
    } else {
      const added = await db.add(quote, { userId: command === distractor ? scope : 'alpha', infer: false })
      assert.equal(added.results.length, 1)
      assert.equal(added.results[0]!.memory, quote)
      ids.set(key, added.results[0]!.id)
    }
  }
  const start = performance.now()
  const hits = variant === 'disabled' ? [] : (await db.search(prompt, { filters: { user_id: scope }, topK: 20 })).results
  const ms = performance.now() - start
  const records = hits.map(hit => {
    const key = [...ids].find(([, id]) => hit.id === id)?.[0]
    assert(key && typeof hit.memory === 'string')
    return { key, quote: hit.memory, score: hit.score }
  })
  cases.push({ id: row.id, variant, records, ms })
}
writeFileSync(file, JSON.stringify(cases), { flag: 'wx' })
console.log('Prepared', cases.length, 'cases')
