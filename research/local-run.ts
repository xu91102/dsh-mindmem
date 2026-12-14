/** Rank a complete panel with one engine per process. Save only source positions and task IDs. */
import assert from 'node:assert/strict'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { localEvidencePool } from '../src/semantic.ts'
import { holdout, localTasks, verifyHits } from './holdout.ts'
import { linkedTasks } from './linked.ts'

const [path, panel, engine, endpoint, dir] = process.argv.slice(2)
assert(path && dir && (panel === 'dev24' || panel === 'temporal' || panel === 'previous' || panel === 'blind' || panel === 'updates' || panel === 'links'))
assert(engine === 'mindmem' || engine === 'mem0')
const port = Number(endpoint)
const tasks = panel === 'links' ? linkedTasks()
  : panel === 'dev24' || panel === 'temporal' ? localTasks(path, panel) : holdout(path, panel)
const output = resolve(dir, engine + '.jsonl')
type Entries = typeof tasks[number]['entries']
type Peer = { prepare(rows: Entries, port: number): Promise<(query: string, k: number) => Promise<Entries>> }
const sdk: Peer | undefined = engine === 'mem0'
  ? await import(new URL('./mem0/locomo.ts', import.meta.url).href) : undefined
const completed = existsSync(output) ? readFileSync(output, 'utf8').trim().split('\n') : []
assert(completed.length <= tasks.length)
let loaded: { entries: Entries; search: Awaited<ReturnType<Peer['prepare']>> } | undefined
for (const [i, task] of tasks.entries()) {
  const { id, entries, question } = task
  if (i < completed.length) {
    const row = JSON.parse(completed[i]!)
    assert(row.engine === engine && row.id === id)
    verifyHits(task, row.retrieved, () => 0)
    continue
  }
  if (sdk && loaded?.entries !== entries) loaded = { entries, search: await sdk.prepare(entries, port) }
  const hits = loaded ? await loaded.search(question, 20)
    : await localEvidencePool(port, entries, question, 20, 262144, AbortSignal.timeout(120000))
  assert(hits)
  const retrieved = hits.map(row => row.id)
  verifyHits(task, retrieved, () => 0)
  appendFileSync(output, JSON.stringify({ engine, id, retrieved }) + '\n', { mode: 0o600 })
}
