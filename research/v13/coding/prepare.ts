/** Offline grading and local retrieval. The SDK owns the process home and must load last. */
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { localEvidencePool } from '../../../src/semantic.ts'
import { grade } from './grade.ts'
import { cap, directory, fingerprint, history, panel, prepared, prompt, root } from './protocol.ts'

const [path, endpoint = '48626'] = process.argv.slice(2)
assert(path)
const dir = directory(path, true)
const port = Number(endpoint)
assert(Number.isSafeInteger(port) && port >= 1 && port <= 65535)
assert.equal(JSON.parse(readFileSync(join(root, 'research/mem0/node_modules/mem0ai/package.json'), 'utf8')).version, '3.3.1')
mkdirSync(dir, { mode: 0o700 })
const tasks = panel()
const entries = history()
const results = grade(tasks)
const { prepare } = await import(new URL('../../mem0/locomo.ts', import.meta.url).href) as {
  prepare(records: typeof entries, port: number): Promise<(query: string, limit: number) => Promise<typeof entries>>
}
const search = await prepare(entries, port)
const rows = []
for (const [i, task] of tasks.entries()) {
  const mindmem = await localEvidencePool(port, entries, task.question, cap, 65536, AbortSignal.timeout(60000), true, true)
  assert(mindmem)
  const mem0 = await search(task.question, cap)
  for (const result of [mindmem, mem0]) prompt(task, result.map(row => row.quote))
  rows.push({ passed: results[i], none: [], mindmem: mindmem.map(r => r.index), mem0: mem0.map(r => r.index) })
}
const data = prepared(tasks, entries).parse({ fingerprint: fingerprint(tasks, entries), rows })
writeFileSync(join(dir, 'prepared.json'), JSON.stringify(data) + '\n', { flag: 'wx', mode: 0o600 })
console.log(JSON.stringify({ tasks: tasks.length, documents: entries.length, tested: results.flat().length,
  passed: results.flat().filter(Boolean).length, queries: rows.length * 2 }))
