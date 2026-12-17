/** Optional Qwen3 embedding retrieval against a trusted, operator-started loopback service. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { widen } from './evidence.ts'
import { prepareRecall, type RankCache } from './retrieval.ts'
import { z } from 'zod'

export const DEFAULT_SEMANTIC_MODEL = 'Qwen3-Embedding-0.6B'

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
export async function localVectors(port: number, texts: string[], signal: AbortSignal, model = DEFAULT_SEMANTIC_MODEL) {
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
      model, input, encoding_format: 'float',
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

export async function cachedLocalVectors(
  port: number, texts: string[], signal: AbortSignal, cache?: VectorCache, model = DEFAULT_SEMANTIC_MODEL,
) {
  if (!cache) return localVectors(port, texts, signal, model)
  const keys = new Map<string, string>()
  const missing: string[] = []
  const resolved = new Map<string, number[]>()
  for (const text of texts) {
    if (keys.has(text)) continue
    const key = port + '\0' + model + '\0' + createHash('sha256').update(text).digest('hex')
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
    const fresh = await localVectors(port, uniqueTexts, signal, model)
    for (const [i, text] of uniqueTexts.entries()) insert(text, fresh[i]!)
  }
  if (missing.length) {
    const vectors = await localVectors(port, missing, signal, model)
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

export interface Source { quote: string; session: string; speaker?: string; key?: string; cue?: string }

/** Pair adjacent rows within a session. Positions are newest first and never join separate projects or sessions. */
export function pairs(entries: Source[]) {
  return entries.map(({ session, quote }, i) => {
    const prior = entries[i + 1]
    return prior?.session === session ? prior.quote + '\n' + quote : quote
  })
}

export function cosine(a: number[], b: number[]) {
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
export function commonality(vectors: number[][]) {
  const mean = meanVector(vectors)
  return vectors.map(vector => cosine(vector, mean))
}

/** Score one original row per position. Neighboring turns provide context only, never additional hits. */
export function prepareSemantic<T extends Source>(
  entries: T[], vectors: number[][], windows = vectors, compact = false, rankCache?: RankCache,
) {
  assert.equal(entries.length, vectors.length)
  assert.equal(entries.length, windows.length)
  const passages = commonality(vectors)
  const exchanges = windows === vectors ? passages : commonality(windows)
  const lexical = prepareRecall(entries.map(({ key, cue, quote, session }, i) => ({
    key: key ?? '', cue: cue ?? quote, quote, session, i,
  })), rankCache)
  const cost = compact ? entries.map(({ quote }) => Math.log(Math.max(60, Buffer.byteLength(quote)) / 60)) : []
  const shortlist = (task: string, query: number[], limit: number) => {
    const bonus = new Float64Array(entries.length)
    for (const [rank, hit] of lexical(task, undefined, entries.length).entries()) bonus[hit.i] = 0.4 / (11 + rank)
    const context = windows.map(v => cosine(v, query))
    const centered = compact ? context.map((value, i) => value - 0.35 * passages[i]!) : []
    const mean = centered.reduce((sum, value) => sum + value, 0) / Math.max(1, centered.length)
    const ranked = entries.map((item, i) => {
      if (compact) {
        // Center neighbor support on the collection so an isolated record incurs no fixed penalty.
        const nearby = (j: number) => entries[j]?.session === item.session ? centered[j]! - mean : 0
        const score = centered[i]! + 2 * bonus[i]!
          + 0.13 * nearby(i + 1) + 0.2 * nearby(i - 1)
        return { item, score, i }
      }
      const own = cosine(vectors[i]!, query)
      const next = i > 0 && entries[i - 1]!.session === item.session ? context[i - 1]! : own
      const score = (own + 0.6 * context[i]! + next) / 2.6
        + bonus[i]! - 0.3 * passages[i]! - 0.15 * exchanges[i]!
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
  model = DEFAULT_SEMANTIC_MODEL, rankCache?: RankCache,
) {
  const texts = [...entries.map(item => item.quote), ...(compact ? [] : pairs(entries)), queryText(task)]
  if (Buffer.byteLength(JSON.stringify(texts)) > maxInputBytes) return
  const unique = [...new Set(texts)]
  const vectors = await cachedLocalVectors(port, unique, signal, cache, model)
  const byText = new Map(unique.map((text, i) => [text, vectors[i]!]))
  const all = texts.map(text => byText.get(text)!)
  const query = all.pop()!
  const rank = prepareSemantic(entries, all.slice(0, entries.length), compact ? undefined : all.slice(entries.length), compact, rankCache)
  if (rerankPort) return rank.rerank(task, query, limit, rerankPort, signal)
  const base = rank(task, query, limit)
  return reviewWidth && entries.length > limit ? widen(base, rank(task, query, entries.length), reviewWidth) : base
}
