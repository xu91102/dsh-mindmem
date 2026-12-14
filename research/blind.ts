/** One independent index per question. Preserve only source IDs and timings until both runs close. */
import assert from 'node:assert/strict'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { holdout } from './holdout.ts'

const [path, engine, portText, destination] = process.argv.slice(2)
assert(path && (engine === 'mindmem' || engine === 'mem0') && destination)
const port = Number(portText)
assert(Number.isSafeInteger(port) && port > 0 && port <= 65535)
const tasks = holdout(path)
const file = resolve(destination)
const completed = existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean) : []
assert(completed.length <= tasks.length)
type Entry = (typeof tasks)[number]['entries'][number]
type Index = { prepare(entries: Entry[], port: number): Promise<(query: string, k: number) => Promise<Entry[]>> }
const { prepare }: Index = engine === 'mem0'
  ? await import(new URL('./mem0/locomo.ts', import.meta.url).href)
  : await import('./compact.ts')
for (const [i, { entries, question, id }] of tasks.entries()) {
  if (i < completed.length) {
    const previous = JSON.parse(completed[i]!)
    assert(previous.id === id && previous.engine === engine)
    continue
  }
  const start = performance.now()
  const query = await prepare(entries, port)
  const indexed = performance.now()
  const hits = await query(question, 20)
  const end = performance.now()
  const retrieved = hits.map(hit => hit.id)
  assert.equal(retrieved.length, 20)
  assert.equal(new Set(retrieved).size, 20)
  appendFileSync(file, JSON.stringify({ engine, id, retrieved,
    indexMs: Math.round(indexed - start), queryMs: Math.round(end - indexed) }) + '\n', { mode: 0o600 })
}
