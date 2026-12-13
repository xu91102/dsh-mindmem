/** Local BGE encoding and lexical retrieval over project-scoped candidates. */
import { strict as assert } from 'node:assert'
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

/**
 * Combine inverse-document-frequency query coverage and normalized BGE similarity. Preserve recency on ties.
 * @param task - Query text.
 * @param entries - Admitted, unexpired candidates only.
 * @param query - Optional normalized query embedding.
 * @param limit - Number admitted to the LLM reranker or local search.
 * @returns Best matches first.
 */
export function rank<T extends MindMemEntry>(task: string, entries: T[], query: number[] | undefined, limit: number): T[] {
  const indexed = entries.map(item => ({ item, tokens: words(item.key + ' ' + item.cue) }))
  const terms = [...words(task)].map((word) => {
    const count = indexed.reduce((n, row) => n + Number(row.tokens.has(word)), 0)
    // Smoothed BM25 inverse document frequency uses only records visible to this request.
    return { word, weight: Math.log((entries.length + 1) / (count + 0.5)) }
  })
  const total = terms.reduce((sum, term) => sum + term.weight, 0)
  return indexed.map(({ item, tokens }) => {
    const matched = terms.reduce((sum, term) => tokens.has(term.word) ? sum + term.weight : sum, 0)
    const overlap = total ? matched / total : 0
    const cosine = query && item.vector ? item.vector.reduce((sum, n, i) => sum + n * (query[i] as number), 0) : 0
    // Apply keyword evidence to the remaining distance to a full match.
    return { item, score: cosine + (1 - cosine) * overlap }
  }).sort((a, b) => b.score - a.score).slice(0, limit).map(row => row.item)
}
