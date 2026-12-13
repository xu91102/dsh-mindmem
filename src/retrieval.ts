/** Local BGE encoding and lexical retrieval over project-scoped candidates. */
import { strict as assert } from 'node:assert'
import { stemmer } from 'stemmer'
import { verifiedAsset } from './assets.ts'
import { join } from 'node:path'
import type { MindMemEntry } from './state.ts'

/** Pinned Xenova/bge-small-zh-v1.5, revision 75c43b069aac4d136ba6bc1122f995fedcfd2781. */
const files = {
  'tokenizer.json': '48cea5d44424912a6fd1ea647bf4fe50b55ab8b1e5879c3275f80e339e8fae26',
  'tokenizer_config.json': 'e6f3b96db926a37d4039995fbf5ad17de158dfb8f6343d607e4dbaad18d75f5a',
  'model_quantized.onnx': '15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc',
}

function checked(root: string, filename: keyof typeof files) {
  return verifiedAsset(join(root, filename), files[filename])
}

interface LocalEncoder {
  encode(text: string): Promise<number[]>
  close(): Promise<void>
}

/**
 * Load verified local assets only. The plugin owns the inference session.
 * @param root - Local BGE directory, empty for lexical ranking alone.
 * @returns Encoder and its disposer when configured.
 */
export async function loadEncoder(root: string): Promise<LocalEncoder | undefined> {
  if (!root) return
  const [vocab, config, bytes] = await Promise.all([
    checked(root, 'tokenizer.json'), checked(root, 'tokenizer_config.json'), checked(root, 'model_quantized.onnx'),
  ])
  const [{ Tokenizer }, ort] = await Promise.all([import('@huggingface/tokenizers'), import('onnxruntime-web')])
  const tokenizer = new Tokenizer(JSON.parse(vocab.toString()) as object, JSON.parse(config.toString()) as object)
  const model = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] })
  const tensor = (ids: number[]) => new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length])
  return {
    async encode(text: string) {
      // BERT reserves the last position for [SEP]. BGE-small uses the first 512-wide hidden state.
      const ids = tokenizer.encode(text).ids.slice(0, 512)
      ids[ids.length - 1] = 102
      const output = await model.run({
        input_ids: tensor(ids), attention_mask: tensor(ids.map(() => 1)), token_type_ids: tensor(ids.map(() => 0)),
      })
      assert(output.last_hidden_state?.data instanceof Float32Array)
      const cls = output.last_hidden_state.data.slice(0, 512)
      const length = Math.hypot(...cls)
      return Array.from(cls, value => value / length)
    },
    close: () => model.release(),
  }
}

const segmenter = new Intl.Segmenter('zh', { granularity: 'word' })

function words(text: string) {
  return new Set(Array.from(segmenter.segment(text.normalize('NFKC').toLowerCase()))
    .filter(part => part.isWordLike).map(part => part.segment))
}

type RecordText = Pick<MindMemEntry, 'key' | 'cue' | 'vector'>
type Episode = RecordText & Pick<MindMemEntry, 'session'> & { quote: string }

function terms(text: string) {
  return new Set([...words(text)].map(token => {
    const bare = token.replace(/['’]s$/u, '')
    return /^[a-z]{4,32}$/u.test(bare) ? stemmer(bare) : bare
  }))
}

const functionWords = terms('what did does when where why which who how would could should is are was were have has do the a an to of for in and on')

function scores<T extends RecordText>(entries: T[], tokens: Set<string>[]) {
  const postings = new Map<string, number[]>()
  for (const [i, row] of tokens.entries()) {
    for (const word of row) {
      const rows = postings.get(word)
      if (rows) rows.push(i)
      else postings.set(word, [i])
    }
  }
  function direct(query: Set<string>, vector: number[] | undefined) {
    const hits = new Float64Array(entries.length)
    let total = 0
    for (const word of query) {
      const rows = postings.get(word) ?? []
      const weight = Math.log((entries.length + 1) / (rows.length + 0.5))
      total += weight
      for (const i of rows) hits[i] = hits[i]! + weight
    }
    return entries.map((item, i) => {
      const overlap = total ? hits[i]! / total : 0
      const cosine = vector && item.vector ? item.vector.reduce((sum, n, j) => sum + n * vector[j]!, 0) : 0
      return { item, i, overlap, score: cosine + (1 - cosine) * overlap }
    }).sort((a, b) => b.score - a.score)
  }
  return { direct, postings }
}

/**
 * Index visible keys and cues for direct search. Input order breaks ties.
 * @param entries - Scope-checked records, newest first.
 * @returns Ranker for the supplied records only.
 */
export function prepareSearch<T extends RecordText>(entries: T[]) {
  const { direct } = scores(entries, entries.map(item => words(item.key + ' ' + item.cue)))
  return (task: string, vector: number[] | undefined, limit: number) =>
    direct(words(task), vector).slice(0, limit).map(row => row.item)
}

/**
 * Rank verified episodes with one round of support from direct matches.
 * A promoted record cannot propagate its score or outrank its supporting match.
 * @param entries - Verified sources from this request only, newest first.
 * @returns A fixed-budget ranker. The direct stage exposes the order before linking for comparison.
 */
export function prepareRecall<T extends Episode>(entries: T[]) {
  const tokens = entries.map(item => terms(item.key + ' ' + item.cue + ' ' + item.quote))
  const { direct, postings } = scores(entries, tokens)
  const neighbors = entries.map((): number[] => [])
  const last = new Map<string, number>()
  for (const [i, item] of entries.entries()) {
    const previous = last.get(item.session)
    if (previous !== undefined) {
      neighbors[previous]!.push(i)
      neighbors[i]!.push(previous)
    }
    last.set(item.session, i)
  }

  return (task: string, vector: number[] | undefined, limit: number, stage: 'direct' | 'linked' = 'linked') => {
    const query = terms(task)
    const content = new Set([...query].filter(term => !functionWords.has(term)))
    const ranked = direct(content.size ? content : query, vector)
    if (stage === 'direct') return ranked.slice(0, limit).map(row => row.item)
    const support = new Float64Array(entries.length)
    for (const { i, overlap, score } of ranked.slice(0, limit)) {
      const strength = Math.min(overlap, score)
      if (strength <= 0) continue
      for (const j of neighbors[i]!) support[j] = Math.max(support[j]!, strength)
      for (const term of tokens[i]!) {
        if (query.has(term) || functionWords.has(term) || term.length < 2 || !/\p{L}/u.test(term)) continue
        const linked = postings.get(term)!
        // A pair receives full support. Discount larger groups and ignore common terms.
        if (linked.length < 2 || linked.length > Math.max(2, Math.sqrt(entries.length))) continue
        for (const j of linked) {
          if (j !== i) support[j] = Math.max(support[j]!, strength * 2 / linked.length)
        }
      }
    }
    for (const row of ranked) {
      const linked = support[row.i]!
      if (linked > 0 && linked > row.score) row.score = (row.score + linked) / 2
    }
    return ranked.sort((a, b) => b.score - a.score).slice(0, limit).map(row => row.item)
  }
}
