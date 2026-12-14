/** Persistent, project-filtered storage probe. Each project has 50 items. No model, embedding or network. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { memory } from '../../plugins/mindmem/store.ts'

const [arm, amount] = process.argv.slice(2)
const size = Number(amount)
assert((arm === 'mindmem' || arm === 'mem0') && [10000, 100000, 1000000].includes(size))
const home = mkdtempSync(join(tmpdir(), 'mindmem-scale-'))
process.env.HOME = process.env.USERPROFILE = home
process.env.MEM0_TELEMETRY = 'false'
assert.equal(homedir(), home)
const count = 20
const width = 50
const project = (n: number) => 'project' + Math.floor(n / width)
const key = (n: number) => 'topic' + (n % width)
const quote = (n: number) => key(n) + ' filed in shelf' + n
const digest = (s: string) => createHash('sha256').update(s).digest('hex')
const vectors = Array.from({ length: width }, (_, i) => Array.from({ length: 64 }, (_, j) => Number(i === j)))

function notes() {
  const path = join(home, '.mindmem', 'codex.sqlite')
  memory('codex', project(0), 'fixture', { action: 'set', key: key(0), quote: quote(0) })
  const db = new DatabaseSync(path)
  try {
    const stmt = db.prepare('INSERT INTO notes (project,key,quote,session,time) VALUES (?,?,?,?,?)')
    const now = Date.now()
    const session = digest('fixture')
    db.exec('BEGIN IMMEDIATE')
    for (let i = 1; i < size; i++) stmt.run(digest(project(i)), key(i), quote(i), session, now)
    db.exec('COMMIT')
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notes').get()!.n, size)
  } finally { db.close() }
  return { path, query: async (n: number) => {
    const text = memory('codex', project(n), 'query', { action: 'search', query: key(n) })
    return text.split('\n').slice(1).map(row => String(JSON.parse(row).quote))
  } }
}

async function vectorsStore() {
  const { createStore } = await import(new URL('../mem0/vectors.ts', import.meta.url).href) as {
    createStore(path: string): {
      insert(vectors: number[][], ids: string[], payloads: { user_id: string; data: string }[]): Promise<void>
      search(query: number[], k: number, filters: { user_id: string }): Promise<{ payload: { data: string } }[]>
    }
  }
  const path = join(home, 'memory.sqlite')
  const store = createStore(path)
  for (let start = 0; start < size; start += 1000) {
    const items = Array.from({ length: 1000 }, (_, j) => start + j)
    await store.insert(items.map(n => vectors[n % width]!), items.map(String),
      items.map(n => ({ user_id: project(n), data: quote(n) })))
  }
  const search = createStore(path)
  return { path, query: async (n: number) => {
    const hits = await search.search(vectors[n % width]!, 20, { user_id: project(n) })
    return hits.map(row => String(row.payload.data))
  } }
}

try {
  const { path, query } = arm === 'mindmem' ? notes() : await vectorsStore()
  const times = []
  let correct = 0
  let leaks = 0
  for (let j = -1; j < count; ++j) {
    const n = (size + 109 + j * 7919) % size
    const start = performance.now()
    const rows = await query(n)
    if (j < 0) continue
    times.push(performance.now() - start)
    if (rows[0] === quote(n)) correct++
    const allowed = new Set(Array.from({ length: width }, (_, k) => quote(n - n % width + k)))
    if (rows.some(row => !allowed.has(row))) leaks++
  }
  times.sort((a, b) => a - b)
  console.log(JSON.stringify({ arm, size, projects: size / width, count, correct, leaks, bytes: statSync(path).size,
    p50Ms: +times[9]!.toFixed(3), p95Ms: +times[18]!.toFixed(3) }))
} finally { rmSync(home, { recursive: true, force: true }) }
