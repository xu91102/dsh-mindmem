/** Local BGE encoding and lexical retrieval over project-scoped candidates. */
import { strict as assert } from 'node:assert'
import { stemmer } from 'stemmer'
import { verifiedAsset } from './assets.ts'
import { join } from 'node:path'
import { intent } from '../plugins/mindmem/intent.ts'
import { prepareLinked, terms, type Episode } from '../plugins/mindmem/ranking.ts'

export { prepareSearch } from '../plugins/mindmem/ranking.ts'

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

/**
 * Keep every eligible candidate available to the DSH selector, including lexical misses.
 * @param entries - Verified sources, newest first.
 * @returns A ranker with English stemming and optional BGE vectors.
 */
export function prepareRecall<T extends Episode>(entries: T[]) {
  return prepareLinked(entries, stemmer, 'pool')
}

const common = terms(
  'what did does when where why which who how would could should will can do is are was were have has the to for from with and that this about into through '
  + 'your our use using make give please only just run need like include help command project file', stemmer,
)

// Local matches must not expand queries for other clients or change model-selection budgets.
function directNeeds(text: string) {
  const needs: string[] = intent(text).needs
  if (/安装说明|使用说明|指南/u.test(text)) needs.push('documentation')
  if (/故障|日志|\b(?:logs|outage)\b/iu.test(text)) needs.push('diagnosis')
  if (/数据库|表结构|迁移|\b(?:database|schema|migrations?|sql)\b/iu.test(text)) needs.push('database')
  if (/格式化|排版|\b(?:re)?format(?:s|ting|ted)?\b/iu.test(text)) needs.push('formatting')
  return needs
}

/** Match a topic and at most one named link. An ambiguous set needs model selection. */
export function directRead(task: string, pool: Episode[]) {
  function topics(text: string) {
    const tokens = [...terms(text, stemmer)].filter(word =>
      !common.has(word) && (/\p{Script=Han}/u.test(word) ? word.length > 1 : word.length > 2))
    return new Set([...tokens, ...directNeeds(text).map(name => '#' + name)])
  }
  const query = topics(task)
  const rows = pool.map(({ key, quote }) => {
    const names = [...quote.matchAll(/\b[A-Z][A-Za-z0-9_-]{2,}\b/gu)].flatMap(([word]) =>
      directNeeds(word).length ? [] : [...topics(word)])
    return { key, words: topics(key + ' ' + quote), names }
  })
  const matches = rows.filter(row => [...row.words].some(word => query.has(word)))
  if (!matches.length) return []

  // A shared task type does not establish which component a rule belongs to.
  const roots = matches.filter(row => row.names.some(name => query.has(name)))
  const anchor = matches.length === 1 ? matches[0] : roots.length === 1 ? roots[0] : undefined
  if (!anchor) return
  const linked = rows.filter(row => row !== anchor
    && anchor.names.some(name => !query.has(name) && row.words.has(name)))
  if (linked.length > 1 || matches.some(row => row !== anchor && !linked.includes(row))) return
  return [anchor.key, ...linked.map(row => row.key)]
}
