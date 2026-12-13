/** Offline paired retrieval on public LoCoMo turns. No generated answers or model calls. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { getEncoding } from 'js-tiktoken'
import { prepareRecall, prepareSearch } from '../src/retrieval.ts'
import panel from './locomo-80.json' with { type: 'json' }

interface Turn { dia_id: string; speaker: string; text: string }
interface Conversation {
  conversation: Record<string, Turn[] | string>
  qa: { question: string; evidence: string[]; category: number }[]
}

const [file, split = 'eval'] = process.argv.slice(2)
assert.ok(file && ['dev', 'eval'].includes(split), 'Usage: node research/multihop.ts path/to/locomo10.json [dev|eval]')
const raw = readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
assert.equal(createHash('sha256').update(raw).digest('hex'),
  '79fa87e90f04081343b8c8debecb80a9a6842b76a7aa537dc9fdf651ea698ff4', 'Unexpected LoCoMo revision')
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
        return { key: '', cue: quote, quote, session, seq, id: dia_id, tokens: encoding.encode(quote).length }
      })
    }).reverse()
}

type Entry = ReturnType<typeof corpus>[number]
type Ranker = ReturnType<typeof prepareSearch<Entry>>

function measure(rank: Ranker, task: string, gold: Set<string>) {
  rank(task, undefined, k)
  const start = performance.now()
  const hits = rank(task, undefined, k)
  const ms = performance.now() - start
  const ids = new Set(hits.map(row => row.id))
  assert.equal(ids.size, k)
  const recall = [...gold].filter(id => ids.has(id)).length / gold.size
  return { recall, complete: recall === 1, tokens: hits.reduce((sum, hit) => sum + hit.tokens, 0), ms }
}

type Result = ReturnType<typeof measure>
const results: { category: number; old: Result; direct: Result; linked: Result }[] = []
const excluded: number[] = []
for (const [i, { conversation, qa }] of conversations.entries()) {
  if ((i < 3) !== (split === 'dev')) continue
  const entries = corpus(conversation)
  const ids = new Set(entries.map(row => row.id))
  assert.equal(ids.size, entries.length)
  const search = prepareSearch(entries)
  const recall = prepareRecall(entries)
  for (const [j, { category, question, evidence: labels }] of qa.entries()) {
    if (category === 5 || exclude.has('conv' + i + '_q' + j)) continue
    const gold = evidence(labels)
    if (!gold.size || [...gold].some(id => !ids.has(id))) {
      excluded.push(category)
      continue
    }
    const old = measure(search, question, gold)
    const direct = measure((...args) => recall(...args, 'direct'), question, gold)
    const linked = measure(recall, question, gold)
    results.push({ category, old, direct, linked })
  }
}

function mean(values: number[]) {
  return values.reduce((a, b) => a + b, 0) / values.length
}

console.table(categories.flatMap((category, i) => {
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
