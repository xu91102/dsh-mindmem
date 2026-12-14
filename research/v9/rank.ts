/** Cold index per history. Alternate first engine and use a single loopback embedding server. */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { structuredRead } from '../../src/structured.ts'
import { freshOrder } from '../v10/panel.ts'
import { localVectors, queryText, rankLocalEvidence } from '../../src/semantic.ts'
import { order, sha, type Entry, type History } from './tasks.ts'

const [directory, endpoint, study = 'v9'] = process.argv.slice(2)
assert(directory && endpoint)
const dir = resolve(directory)
const port = Number(endpoint)
assert(study === 'v9' || study === 'v10')
const histories = study === 'v10' ? freshOrder(dir) : order(dir)
mkdirSync(join(dir, 'ranks'), { recursive: true, mode: 0o700 })
const { prepare } = await import(new URL('../mem0/locomo.ts', import.meta.url).href) as {
  prepare(entries: Entry[], port: number): Promise<(query: string, limit: number) => Promise<Entry[]>>
}
const embed = (texts: string[]) => localVectors(port, texts, AbortSignal.timeout(180000))
const ids = (rows: Entry[]) => rows.map(row => row.index)

async function measure({ entries, questions }: History, engine: 'mindmem' | 'mem0') {
  const start = performance.now()
  const oss = engine === 'mem0' ? await prepare(entries, port) : undefined
  const vectors = oss ? [] : await embed(entries.map(row => row.quote))
  const indexMs = performance.now() - start
  const ranks = []
  for (const { question } of questions) {
    const begin = performance.now()
    let selected: Entry[]
    let fixed: Entry[]
    if (oss) {
      selected = fixed = await oss(question, 20)
    } else {
      const direct = study === 'v10' ? structuredRead(entries, question, 20) : undefined
      const localMs = performance.now() - begin
      // The fixed-width control needs query vectors even when the deployed read skips that request.
      const [query, raw] = await embed([queryText(question), question])
      assert(query && raw)
      selected = direct ?? rankLocalEvidence(entries, vectors, question, query, raw, 20, true)
      const queryMs = direct ? localMs : performance.now() - begin
      fixed = rankLocalEvidence(entries, vectors, question, query, raw, 20, false)
      ranks.push({ selected: ids(selected), fixed: ids(fixed), queryMs,
        ...(study === 'v10' ? { structured: !!direct } : {}) })
      continue
    }
    ranks.push({ selected: ids(selected), fixed: ids(fixed), queryMs: performance.now() - begin })
  }
  return { indexMs, ranks }
}

for (const [i, history] of histories.entries()) {
  const file = join(dir, 'ranks', i + '.json')
  if (existsSync(file)) continue
  const result: Record<string, Awaited<ReturnType<typeof measure>>> = {}
  const arms = ['mindmem', 'mem0'] as const
  for (const engine of i % 2 ? arms.toReversed() : arms) result[engine] = await measure(history, engine)
  writeFileSync(file + '.tmp', JSON.stringify({ hash: sha(JSON.stringify(history)), ...result }) + '\n', { mode: 0o600 })
  renameSync(file + '.tmp', file)
}
