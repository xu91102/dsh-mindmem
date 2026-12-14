/** Offline paired retrieval on public LoCoMo turns. No generated answers. An optional loopback service embeds public text. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { getEncoding } from 'js-tiktoken'
import { prepareRecall, prepareSearch } from '../src/retrieval.ts'
import { compactQuery, localVectors, meanVector, pairs, prepareSemantic, queryViews } from '../src/semantic.ts'
import panel from './locomo-80.json' with { type: 'json' }

interface Turn { dia_id: string; speaker: string; text: string }
interface Conversation {
  conversation: Record<string, Turn[] | string>
  qa: { question: string; evidence: string[]; category: number }[]
}

const [file, split = 'eval', flag, portText, rerankText] = process.argv.slice(2)
assert.ok(file && ['dev', 'eval'].includes(split), 'Usage: node research/multihop.ts path/to/locomo10.json [dev|eval]')
const audit = process.env.MINDMEM_RETRIEVAL_LOG && resolve(process.env.MINDMEM_RETRIEVAL_LOG)
const mem0 = flag === '--mem0'
const compact = flag === '--compact'
const semantic = flag === '--semantic' || mem0 || compact
const port = Number(portText)
const rerankPort = Number(rerankText)
assert.ok(!rerankText || semantic && !mem0 && Number.isSafeInteger(rerankPort) && rerankPort > 0 && rerankPort <= 65535)
assert.ok(!flag || semantic && Number.isSafeInteger(port) && port > 0 && port <= 65535, 'Use --semantic PORT')
const raw = readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
assert.equal(createHash('sha256').update(raw).digest('hex'),
  '79fa87e90f04081343b8c8debecb80a9a6842b76a7aa537dc9fdf651ea698ff4', 'Unexpected LoCoMo revision')
if (audit) writeFileSync(audit, '', { flag: 'wx', mode: 0o600 })
const conversations = JSON.parse(raw) as Conversation[]
const exclude = new Set(panel.map(row => row.id))
const encoding = getEncoding('o200k_base')
const k = 20
const categories = ['multi-hop', 'temporal', 'open-domain', 'single-hop']

function evidence(items: string[]) {
  return new Set(items.flatMap(item => item.trim().split(/[;\s]+/u)).map(part => {
    const id = /^D:?(\d+):(\d+)$/u.exec(part)
    return id ? 'D' + Number(id[1]) + ':' + Number(id[2]) : part
  }))
}

function corpus(history: Conversation['conversation']) {
  return Object.keys(history).filter(key => /^session_\d+$/u.test(key))
    .sort((a, b) => Number(a.slice(8)) - Number(b.slice(8)))
    .flatMap(session => {
      const turns = history[session]
      assert.ok(Array.isArray(turns))
      return turns.map(({ speaker, text, dia_id }, seq) => {
        const quote = speaker + ': ' + text
        return { key: '', cue: quote, quote, speaker, session, seq, id: dia_id, tokens: encoding.encode(quote).length }
      })
    }).reverse()
}

type Entry = ReturnType<typeof corpus>[number]
type Ranker = ReturnType<typeof prepareSearch<Entry>>
type Comparison = { prepare(entries: Entry[], port: number): Promise<(query: string, limit: number) => Promise<Entry[]>> }
// The optional SDK and its native database are installed separately under research/mem0.
const peer: Comparison | undefined = mem0 ? await import(new URL('./mem0/locomo.ts', import.meta.url).href) : undefined

function measure(rank: Ranker, task: string, gold: Set<string>) {
  rank(task, undefined, k)
  const start = performance.now()
  const hits = rank(task, undefined, k)
  const ms = performance.now() - start
  const ids = new Set(hits.map(row => row.id))
  assert.equal(ids.size, k)
  const recall = [...gold].filter(id => ids.has(id)).length / gold.size
  return { ids: [...ids], recall, complete: recall === 1, tokens: hits.reduce((sum, hit) => sum + hit.tokens, 0), ms }
}

type Result = ReturnType<typeof measure>
const results: { category: number; old: Result; direct: Result; linked: Result }[] = []
const semanticRows: { base: Result; enhanced: Result; queryMs: number }[] = []
let indexMs = 0
const excluded: number[] = []
for (const [i, { conversation, qa }] of conversations.entries()) {
  if ((i < 3) !== (split === 'dev')) continue
  const entries = corpus(conversation)
  const ids = new Set(entries.map(row => row.id))
  assert.equal(ids.size, entries.length)
  const search = prepareSearch(entries)
  const recall = prepareRecall(entries)
  const indexStart = performance.now()
  const encode = (texts: string[]) => localVectors(port, texts, AbortSignal.timeout(180000))
  const compare = await peer?.prepare(entries, port)
  const rank = semantic && !mem0 ? prepareSemantic(entries, await encode(entries.map(e => e.quote)), compact ? undefined : await encode(pairs(entries)), compact) : undefined
  indexMs += performance.now() - indexStart
  for (const [j, { category, question, evidence: labels }] of qa.entries()) {
    if (semantic && category !== 1) continue
    if (category === 5 || exclude.has('conv' + i + '_q' + j)) continue
    const gold = evidence(labels)
    if (!gold.size || [...gold].some(id => !ids.has(id))) {
      excluded.push(category)
      continue
    }
    const old = measure(search, question, gold)
    const direct = measure((...args) => recall(...args, 'direct'), question, gold)
    const linked = measure(recall, question, gold)
    if (compare) {
      const start = performance.now()
      const hits = await compare(question, k)
      const queryMs = performance.now() - start
      semanticRows.push({ base: linked, enhanced: measure(() => hits, question, gold), queryMs })
    } else if (rank) {
      const start = performance.now()
      const views = await encode(queryViews(question, entries))
      const query = compact ? compactQuery(views) : meanVector(views)
      const hits = rerankPort
        ? await rank.rerank(question, query, k, rerankPort, AbortSignal.timeout(30000))
        : rank(question, query, k)
      const queryMs = performance.now() - start
      const enhanced = measure(() => hits, question, gold)
      semanticRows.push({ base: linked, enhanced, queryMs })
    }
    if (audit && category === 1) {
      const hits = semantic ? semanticRows.at(-1)!.enhanced : linked
      appendFileSync(audit, JSON.stringify({
        id: 'conv' + i + '_q' + j, expected: [...gold], retrieved: hits.ids,
      }) + '\n')
    }
    results.push({ category, old, direct, linked })
  }
}

function mean(values: number[]) {
  return values.reduce((a, b) => a + b, 0) / values.length
}

if (semantic) {
  const times = semanticRows.map(r => r.queryMs + r.enhanced.ms).sort((a, b) => a - b)
  const percentile = (p: number) => Number(times[Math.ceil(p * times.length) - 1]!.toFixed(2))
  const recall = (arm: 'base' | 'enhanced') => 100 * mean(semanticRows.map(row => row[arm].recall))
  console.log(JSON.stringify({
    split, engine: mem0 ? 'Mem0 OSS' : compact ? 'MindMem compact' : 'MindMem', reranked: Boolean(rerankPort), n: times.length, excluded: excluded.length, indexMs: Math.round(indexMs),
    baseline: recall('base'), recall: recall('enhanced'),
    complete: semanticRows.filter(r => r.enhanced.complete).length,
    gained: semanticRows.filter(r => r.enhanced.complete && !r.base.complete).length,
    lost: semanticRows.filter(r => !r.enhanced.complete && r.base.complete).length,
    meanTokens: Math.round(mean(semanticRows.map(r => r.enhanced.tokens))),
    p50ms: percentile(0.5), p95ms: percentile(0.95),
  }))
} else console.table(categories.flatMap((category, i) => {
  const rows = results.filter(row => row.category === i + 1)
  return (['old', 'direct', 'linked'] as const).map(arm => {
    const group = rows.map(row => row[arm])
    const times = group.map(row => row.ms).sort((a, b) => a - b)
    return {
      split, category, arm, n: group.length, excluded: excluded.filter(c => c === i + 1).length,
      recallPct: (mean(group.map(row => row.recall)) * 100).toFixed(2),
      complete: group.filter(row => row.complete).length,
      gainedVsOld: rows.filter(row => row[arm].complete && !row.old.complete).length,
      lostVsOld: rows.filter(row => !row[arm].complete && row.old.complete).length,
      meanTokens: Math.round(mean(group.map(row => row.tokens))),
      p50ms: mean(times.slice(Math.floor((times.length - 1) / 2), Math.floor(times.length / 2) + 1)).toFixed(3),
    }
  })
}))
