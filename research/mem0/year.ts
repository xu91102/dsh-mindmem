/** Persistent SDK writes and inventory readback. A new SDK client is opened each simulated month. */
import assert from 'node:assert/strict'
import { mock } from 'node:test'
import { dayMs, simulatedYear } from '../v9/year.ts'
import { sha } from '../v9/tasks.ts'
import { openStore } from './client.ts'

const ids = new Map<string, string>()
const start = Date.UTC(2025, 0, 1)
mock.timers.enable({ apis: ['Date'], now: start })
try {
  const result = await simulatedYear(async () => {
    const db = openStore(Number(process.argv[2]), true)
    return {
      async put(project, key, quote) {
        const target = project + '/' + key
        const id = ids.get(target)
        if (id) await db.update(id, { text: quote })
        else {
          const added = await db.add(quote, { userId: project, infer: false })
          assert.equal(added.results.length, 1)
          ids.set(target, added.results[0]!.id)
        }
      },
      async remove(project, key) {
        const id = ids.get(project + '/' + key)
        assert(id)
        await db.delete(id)
      },
      async digests(project) {
        const records = await db.getAll({ filters: { user_id: project }, topK: 96 })
        return records.results.map(row => sha(row.memory))
      },
      async close() { /* SDK has no close API. The standalone process owns the temporary directory. */ },
    }
  }, day => mock.timers.setTime(start + day * dayMs))
  console.log(JSON.stringify(result))
} finally { mock.timers.reset() }
