/** Optional Qwen3 embedding retrieval against a trusted, operator-started loopback service. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { stemmer } from 'stemmer'
import { terms } from '../plugins/mindmem/ranking.ts'
import { contextualRead } from './structured.ts'
import { adaptiveRead } from './adaptive.ts'
import { linkedEvidence } from './links.ts'
import { widen } from './evidence.ts'
import { prepareRecall } from './retrieval.ts'
import { z } from 'zod'

const batch = z.object({
  data: z.array(z.object({
    index: z.int().nonnegative(), embedding: z.array(z.number()).min(1).max(8192),
  })),
})

async function post(port: number, endpoint: '/rerank' | '/v1/embeddings', body: object, signal: AbortSignal): Promise<unknown> {
  assert(Number.isSafeInteger(port) && port > 0 && port <= 65535)
  const response = await fetch('http://127.0.0.1:' + port + endpoint, {
    method: 'POST', redirect: 'error', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  assert(response.ok && response.body, 'Local retrieval request failed')
  const parts: Uint8Array[] = []
  let bytes = 0
  for await (const chunk of response.body) {
    bytes += chunk.length
    assert(bytes <= 8 * 1024 * 1024, 'Oversized local response')
    parts.push(chunk)
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'))
}

/** Fetch bounded batches without credentials, redirects or persistent storage. */
export async function localVectors(port: number, texts: string[], signal: AbortSignal) {
  assert(Number.isSafeInteger(port) && port > 0 && port <= 65535)
  const result: number[][] = []
  for (let start = 0; start < texts.length;) {
    // Avoid packing several large documents into one local embedding request.
    const input = [texts[start++]!]
    let bytes = Buffer.byteLength(input[0]!)
    while (start < texts.length && input.length < 32) {
      const next = texts[start]!
      bytes += Buffer.byteLength(next)
      if (bytes > 8192) break
      input.push(next)
      start++
    }
    const { data } = batch.parse(await post(port, '/v1/embeddings', {
      model: 'Qwen3-Embedding-0.6B', input, encoding_format: 'float',
    }, signal))
    assert.equal(data.length, input.length)
    for (const [position, row] of data.sort((a, b) => a.index - b.index).entries()) {
      assert.equal(row.index, position)
      if (result.length) assert.equal(row.embedding.length, result[0]!.length)
      const length = Math.hypot(...row.embedding)
      assert(Number.isFinite(length) && length > 0)
      result.push(row.embedding.map(n => n / length))
    }
  }
  return result
}

/** Instance-scoped LRU cache for normalized embeddings keyed by port and text digest. */
export type VectorCache = Map<string, number[]>

/** Create an empty LRU vector cache for a single plugin lifetime. */
export function createVectorCache(): VectorCache {
  return new Map()
}

const MAX_VECTOR_CACHE = 2048

async function cachedLocalVectors(port: number, texts: string[], signal: AbortSignal, cache?: VectorCache) {
  if (!cache) return localVectors(port, texts, signal)
  const keys = new Map<string, string>()
  const missing: string[] = []
  const resolved = new Map<string, number[]>()
  for (const text of texts) {
    if (keys.has(text)) continue
    const key = port + '\0' + createHash('sha256').update(text).digest('hex')
    keys.set(text, key)
    const hit = cache.get(key)
    if (hit) {
      cache.delete(key)
      cache.set(key, hit)
      resolved.set(text, hit)
    } else {
      missing.push(text)
    }
  }
  const insert = (text: string, vector: number[]) => {
    cache.set(keys.get(text)!, vector)
    resolved.set(text, vector)
    if (cache.size > MAX_VECTOR_CACHE) {
      const oldest = cache.keys().next().value
      if (oldest !== undefined) cache.delete(oldest)
    }
  }
  const reembedAll = async () => {
    cache.clear()
    const uniqueTexts = [...keys.keys()]
    const fresh = await localVectors(port, uniqueTexts, signal)
    for (const [i, text] of uniqueTexts.entries()) insert(text, fresh[i]!)
  }
  if (missing.length) {
    const vectors = await localVectors(port, missing, signal)
    const dim = vectors[0]?.length
    const mismatch = dim !== undefined && [...resolved.values()].some(vector => vector.length !== dim)
    if (mismatch) await reembedAll()
    else for (const [i, text] of missing.entries()) insert(text, vectors[i]!)
  } else if (new Set([...resolved.values()].map(vector => vector.length)).size > 1) {
    await reembedAll()
  }
  return texts.map(text => resolved.get(text)!)
}

/** Qwen query instruction. The stored episode texts remain verbatim. */
export function queryText(task: string) {
  return 'Instruct: Retrieve conversation turns containing facts needed to answer the question about the people, events or project.\nQuery: ' + task
}

interface Source { quote: string; session: string; speaker?: string; key?: string; cue?: string }

/** Pair a named English question with the way the speaker might refer to themselves in a reply. */
export function queryViews(task: string, entries: Source[]) {
  const names = new Set(entries.flatMap(entry => entry.speaker ? [entry.speaker] : []))
  const original = queryText(task)
  if (!names.size) return [original]
  const firstPerson = task.replace(/\b([a-zA-Z]+)(['’]s)?\b/gu, (token, name: string, possessive?: string) =>
    names.has(name) ? (possessive ? 'my' : 'I') : token)
  if (firstPerson === task) return [original]
  return [original, queryText(firstPerson.replace(/\bI and I\b/gu, 'we'))]
}

/** Retain the original referent and favor a first-person match when both wordings are available. */
export function compactQuery(views: number[][]) {
  assert(views.length === 1 || views.length === 2)
  const [original, firstPerson] = views
  if (!firstPerson) return original!
  assert.equal(original!.length, firstPerson.length)
  return original!.map((value, i) => 0.25 * value + 0.75 * firstPerson[i]!)
}

/** Pair adjacent rows within a session. Positions are newest first and never join separate projects or sessions. */
export function pairs(entries: Source[]) {
  return entries.map(({ session, quote }, i) => {
    const prior = entries[i + 1]
    return prior?.session === session ? prior.quote + '\n' + quote : quote
  })
}

function cosine(a: number[], b: number[]) {
  assert.equal(a.length, b.length)
  let score = 0
  for (let j = 0; j < a.length; ++j) score += a[j]! * b[j]!
  return score
}

/** Equal-weight average of normalized embeddings for a query or a collection. */
export function meanVector(vectors: number[][]) {
  const mean = Array<number>(vectors[0]?.length ?? 0).fill(0)
  for (const vector of vectors) {
    assert.equal(vector.length, mean.length)
    for (let j = 0; j < mean.length; j++) mean[j] = mean[j]! + vector[j]! / vectors.length
  }
  return mean
}

/** Dot products with the mean vector measure how much a passage resembles the whole collection. */
function commonality(vectors: number[][]) {
  const mean = meanVector(vectors)
  return vectors.map(vector => cosine(vector, mean))
}

/** Earlier statements can introduce a fact that later questions repeat. Bound the length bonus. */
function dialogueSupport(entries: Source[]) {
  const positions = new Map<string, number>()
  return entries.toReversed().map(({ quote, session, speaker }) => {
    const position = (positions.get(session) ?? 0) + 1
    positions.set(session, position)
    const firstPerson = /\b(?:I|me|my|mine|myself|we|us|our|ours|ourselves)\b|我/iu.test(quote)
    const report = /\b(?:I|we)(?:['’]ve| (?:have|just|recently|went|am|was|had|got|started|took|did|[a-z]+ed))\b|我(?:们)?(?:已经|曾经|最近|刚|去过)/iu.test(quote)
    const detail = Math.log(Math.min(300, Math.max(30, quote.length)) / 30)
    const dialogue = speaker ? 0.035 / Math.sqrt(position) + 0.015 * detail : 0
    return dialogue + (firstPerson ? 0.02 : 0) + (report ? 0.015 : 0)
  }).reverse()
}

/** Score one original row per position. Neighboring turns provide context only, never additional hits. */
export function prepareSemantic<T extends Source>(entries: T[], vectors: number[][], windows = vectors, compact = false) {
  assert.equal(entries.length, vectors.length)
  assert.equal(entries.length, windows.length)
  const support = dialogueSupport(entries)
  const passages = commonality(vectors)
  const exchanges = windows === vectors ? passages : commonality(windows)
  const lexical = prepareRecall(entries.map(({ key, cue, quote, session }, i) => ({
    key: key ?? '', cue: cue ?? quote, quote, session, i,
  })))
  const cost = compact ? entries.map(({ quote }) => Math.log(Math.max(60, Buffer.byteLength(quote)) / 60)) : []
  const shortlist = (task: string, query: number[], limit: number) => {
    const words = (text: string) => ' ' + text.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim() + ' '
    const subject = words(task)
    const bonus = new Float64Array(entries.length)
    for (const [rank, hit] of lexical(task, undefined, entries.length).entries()) bonus[hit.i] = 0.4 / (11 + rank)
    const context = windows.map(v => cosine(v, query))
    const centered = compact ? context.map((value, i) => value - 0.35 * passages[i]!) : []
    const mean = centered.reduce((sum, value) => sum + value, 0) / Math.max(1, centered.length)
    const ranked = entries.map((item, i) => {
      const named = item.speaker && subject.includes(words(item.speaker))
      if (compact) {
        // Center neighbor support on the collection so an isolated record incurs no fixed penalty.
        const nearby = (j: number) => entries[j]?.session === item.session ? centered[j]! - mean : 0
        const score = centered[i]! + (named ? 0.13 : 0) + 2 * bonus[i]! + support[i]!
          + 0.13 * nearby(i + 1) + 0.2 * nearby(i - 1)
        return { item, score, i }
      }
      const own = cosine(vectors[i]!, query)
      const next = i > 0 && entries[i - 1]!.session === item.session ? context[i - 1]! : own
      const score = (own + 0.6 * context[i]! + next) / 2.6 + (named ? 0.1 : 0)
        + bonus[i]! + support[i]! - 0.3 * passages[i]! - 0.15 * exchanges[i]!
      return { item, score, i }
    })
    if (compact && limit > 0 && limit < ranked.length) {
      // Preserve the strongest quarter. Favor concise evidence where candidates compete for the remaining slots.
      ranked.sort((a, b) => b.score - a.score)
      for (const row of ranked.slice(Math.ceil(limit / 4))) row.score -= Math.min(0.2, 0.115 * cost[row.i]!)
    }
    return ranked.sort((a, b) => b.score - a.score).slice(0, limit)
  }
  const rank = (task: string, query: number[], limit: number) => shortlist(task, query, limit).map(row => row.item)
  async function rerank(task: string, query: number[], limit: number, port: number, signal: AbortSignal) {
    const candidates = shortlist(task, query, 3 * limit)
    if (candidates.length <= limit) return candidates.map(row => row.item)
    const documents = candidates.map(row => row.item.quote)
    const { results } = z.object({
      results: z.array(z.object({ index: z.int().nonnegative(), relevance_score: z.number().min(0).max(1) })),
    }).parse(await post(port, '/rerank', { query: task, documents, top_n: documents.length }, signal))
    assert.equal(results.length, candidates.length)
    for (const [index, row] of results.sort((a, b) => a.index - b.index).entries()) {
      assert.equal(row.index, index)
      const p = row.relevance_score
      candidates[index]!.score += 0.01 * Math.log((p + 0.00001) / (1 - p + 0.00001))
    }
    return candidates.sort((a, b) => b.score - a.score).slice(0, limit).map(row => row.item)
  }
  return Object.assign(rank, { rerank })
}

/** Use an explicit loopback port only after scope and original text have been verified. */
export async function semanticPool<T extends Source>(
  port: number, entries: T[], task: string, limit: number, maxInputBytes: number, signal: AbortSignal,
  rerankPort?: number, compact = false, reviewWidth?: number, cache?: VectorCache,
) {
  const texts = [...entries.map(item => item.quote), ...(compact ? [] : pairs(entries)), ...queryViews(task, entries)]
  if (Buffer.byteLength(JSON.stringify(texts)) > maxInputBytes) return
  const unique = [...new Set(texts)]
  const vectors = await cachedLocalVectors(port, unique, signal, cache)
  const byText = new Map(unique.map((text, i) => [text, vectors[i]!]))
  const all = texts.map(text => byText.get(text)!)
  const views = all.splice((compact ? 1 : 2) * entries.length)
  const query = compact ? compactQuery(views) : meanVector(views)
  const rank = prepareSemantic(entries, all.slice(0, entries.length), compact ? undefined : all.slice(entries.length), compact)
  if (rerankPort) return rank.rerank(task, query, limit, rerankPort, signal)
  const base = rank(task, query, limit)
  return reviewWidth && entries.length > limit ? widen(base, rank(task, query, entries.length), reviewWidth) : base
}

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
