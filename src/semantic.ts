/** Optional Qwen3 embedding retrieval against a trusted, operator-started loopback service. */
import assert from 'node:assert/strict'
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
  for (let start = 0; start < texts.length; start += 32) {
    const input = texts.slice(start, start + 32)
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

/** Score one original row per position. Neighboring turns provide context only, never additional hits. */
export function prepareSemantic<T extends Source>(entries: T[], vectors: number[][], windows = vectors) {
  assert.equal(entries.length, vectors.length)
  assert.equal(entries.length, windows.length)
  const lexical = prepareRecall(entries.map(({ key, cue, quote, session }, i) => ({
    key: key ?? '', cue: cue ?? quote, quote, session, i,
  })))
  const shortlist = (task: string, query: number[], limit: number) => {
    const bonus = new Float64Array(entries.length)
    for (const [rank, hit] of lexical(task, undefined, entries.length).entries()) bonus[hit.i] = 0.4 / (11 + rank)
    const context = windows.map(v => cosine(v, query))
    const ranked = entries.map((item, i) => {
      const own = cosine(vectors[i]!, query)
      const next = i > 0 && entries[i - 1]!.session === item.session ? context[i - 1]! : own
      const named = item.speaker && task.toLowerCase().includes(item.speaker.toLowerCase())
      const score = (own + 0.6 * context[i]! + next) / 2.6 + (named ? 0.1 : 0) + bonus[i]!
      return { item, score }
    })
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
  port: number, entries: T[], task: string, limit: number, maxInputBytes: number, signal: AbortSignal, rerankPort?: number,
) {
  const texts = [...entries.map(item => item.quote), ...pairs(entries), queryText(task)]
  if (Buffer.byteLength(JSON.stringify(texts)) > maxInputBytes) return
  const unique = [...new Set(texts)]
  const vectors = await localVectors(port, unique, signal)
  const byText = new Map(unique.map((text, i) => [text, vectors[i]!]))
  const all = texts.map(text => byText.get(text)!)
  const query = all.pop()!
  const rank = prepareSemantic(entries, all.slice(0, entries.length), all.slice(entries.length))
  return rerankPort ? rank.rerank(task, query, limit, rerankPort, signal) : rank(task, query, limit)
}
