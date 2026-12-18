/** Reproduce earlier local retrieval baselines in isolation from the agent runtime. */
import assert from 'node:assert/strict'
import { cachedLocalVectors, commonality, cosine, queryText, type Source, type VectorCache } from '../../src/semantic.ts'
export { createVectorCache, semanticPool } from '../../src/semantic.ts'
import { stemmer } from 'stemmer'
import { terms } from '../../plugins/mindmem/ranking.ts'
import { contextualRead } from './structured.ts'
import { adaptiveRead } from './adaptive.ts'
import { linkedEvidence } from './links.ts'

const questionWords = terms(
  'my your what where when did between first come which time any days weeks months many much next to from long '
  + 'has how before after ago or had tell about for all have our of the it is make can could will and a an me are '
  + 'was were that this with in on at do you been so out be would i by some 什么 时候 多少 我们 怎么 哪些 之前 之后',
  stemmer,
)

/** Weight distinctive query terms once per original, even if a turn repeats the same term. */
function questionOverlap(task: string, entries: Source[]) {
  const counts = new Map([...terms(task, stemmer)].filter(t => t.length > 1 && !questionWords.has(t)).map(t => [t, 0]))
  const matches = entries.map(({ quote }) => {
    const words = [...terms(quote, stemmer)].filter(t => counts.has(t))
    for (const word of words) counts.set(word, counts.get(word)! + 1)
    return words
  })
  let total = 0
  for (const [word, count] of counts) {
    const weight = Math.log((entries.length + 1) / (count + 1))
    counts.set(word, weight)
    total += weight
  }
  return matches.map(words => {
    const weights = words.map(t => counts.get(t)!)
    const covered = weights.reduce((sum, weight) => sum + weight, 0) / (total || 1)
    return 0.144 * covered + 0.016 * Math.max(...weights, 0)
  })
}

/** A report of an event carries more evidence than a follow-up question about it. */
function eventSupport(text: string, opening: boolean) {
  const report = /\b(?:i|we)(?:['’]ve| (?:have|just|recently|went|am|was|had|got|started|took|did|[a-z]+ed|bought|won|made|met|saw|tried|began|joined|turned|ate|gave|spent|told|found|ran|put|moved|flew|brought|lost))\b|我(?:们)?(?:已经|曾经|最近|刚|去过)/iu.test(text)
  const subject = /\b(?:i|we)\b|我/iu.test(text)
  const personal = /\b(?:my|mine|i|me|our|us|we)\b|我/iu.test(text)
  const dated = /\b(?:(?:last|this|past|next) (?:week|weekend|year|month|sunday|monday|tuesday|wednesday|thursday|friday|saturday)|yesterday|ago|recently|today)\b|昨天|今天|最近|上周|上个月|去年/iu.test(text)
  return (report ? 1 : 0) + (subject ? 0.6 : 0) + (personal ? 0.4 : 0)
    + (opening ? 0.35 : 0) + (dated ? 0.4 : 0) - (/[?？]/u.test(text) ? 0.3 : 0)
}

/** Rank verified project originals locally. An undefined result requests the normal fallback, an empty list abstains. */
export async function localEvidencePool<T extends Source>(
  port: number, entries: T[], task: string, limit: number, maxInputBytes: number, signal: AbortSignal,
  adaptive = false, structured = false, cache?: VectorCache,
) {
  if (!entries.length) return []
  const texts = [...entries.map(row => row.quote), queryText(task), task]
  if (Buffer.byteLength(JSON.stringify(texts)) > maxInputBytes) return
  if (structured) {
    const local = contextualRead(entries, task, limit)
    if (local) return local
  }
  const vectors = await cachedLocalVectors(port, texts, signal, cache)
  const raw = vectors.pop()!
  const query = vectors.pop()!
  return rankLocalEvidence(entries, vectors, task, query, raw, limit, adaptive)
}

/** Rank already embedded originals, keeping query vectors separate from stored content. */
export function rankLocalEvidence<T extends Source>(
  entries: T[], vectors: number[][], task: string, query: number[], raw: number[], limit: number, adaptive: boolean,
) {
  assert.equal(entries.length, vectors.length)
  const shared = commonality(vectors)
  const lexical = questionOverlap(task, entries)
  const ranked = entries.map((item, i) => {
    const similarity = 0.65 * cosine(vectors[i]!, query) + 0.35 * cosine(vectors[i]!, raw)
    const report = eventSupport(item.quote, entries[i + 1]?.session !== item.session)
    const bytes = Buffer.byteLength(item.quote)
    const score = similarity - 0.27 * shared[i]! + lexical[i]! + 0.065 * report - 0.045 * Math.log(Math.max(1, bytes / 300))
    return { item, similarity, score, bytes }
  })
  if (!ranked.some(row => row.similarity >= 0.2)) return []
  // Keep the strongest matches intact. Favor shorter alternatives for the remaining positions.
  ranked.sort((a, b) => b.score - a.score)
  for (const row of ranked.slice(Math.ceil(limit * 0.4))) row.score -= 0.12 * Math.log(Math.max(1, row.bytes / 72))
  ranked.sort((a, b) => b.score - a.score)
  const ordered = ranked.map(row => row.item)
  const linked = linkedEvidence(task, ordered, limit)
  if (!adaptive) return linked
  const head = new Set(linked)
  return adaptiveRead(task, [...linked, ...ordered.filter(row => !head.has(row))], limit, entries)
}
