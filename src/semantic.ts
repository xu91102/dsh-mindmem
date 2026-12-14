/** Optional Qwen3 embedding retrieval against a trusted, operator-started loopback service. */
import assert from 'node:assert/strict'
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
  port: number, entries: T[], task: string, limit: number, maxInputBytes: number, signal: AbortSignal, rerankPort?: number, compact = false, reviewWidth?: number,
) {
  const texts = [...entries.map(item => item.quote), ...(compact ? [] : pairs(entries)), ...queryViews(task, entries)]
  if (Buffer.byteLength(JSON.stringify(texts)) > maxInputBytes) return
  const unique = [...new Set(texts)]
  const vectors = await localVectors(port, unique, signal)
  const byText = new Map(unique.map((text, i) => [text, vectors[i]!]))
  const all = texts.map(text => byText.get(text)!)
  const views = all.splice((compact ? 1 : 2) * entries.length)
  const query = compact ? compactQuery(views) : meanVector(views)
  const rank = prepareSemantic(entries, all.slice(0, entries.length), compact ? undefined : all.slice(entries.length), compact)
  if (rerankPort) return rank.rerank(task, query, limit, rerankPort, signal)
  const base = rank(task, query, limit)
  return reviewWidth && entries.length > limit ? widen(base, rank(task, query, entries.length), reviewWidth) : base
}
