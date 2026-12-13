import { expect, it, vi } from 'vitest'
import { loadEncoder, rank } from '../src/retrieval.ts'
import type { MindMemEntry } from '../src/state.ts'

const release = vi.hoisted(() => vi.fn())
vi.mock('../src/assets.ts', () => ({ verifiedAsset: async () => Buffer.from('{}') }))
vi.mock('@huggingface/tokenizers', () => ({
  Tokenizer: class {
    encode() { return { ids: [101, 5, 102] } }
  },
}))
vi.mock('onnxruntime-web', () => ({
  Tensor: class { readonly type = 'int64' },
  InferenceSession: {
    create: async () => ({
      run: async () => ({ last_hidden_state: { data: Float32Array.from([3, 4, ...Array<number>(1022).fill(0)]) } }),
      release,
    }),
  },
}))

it('uses normalized CLS cosine to retrieve a paraphrase before a newer lexical miss', async () => {
  const model = await loadEncoder('local')
  if (!model) throw new Error('encoder unavailable')
  const vector = await model.encode('生成安装包')
  expect(vector).toHaveLength(512)
  expect(vector.slice(0, 2)).toEqual([0.6, 0.8])
  const entry: MindMemEntry = { key: 'color', kind: 'project', cue: '配色', session: 'a', time: 1, start: 0, length: 1, seq: 1 }
  const exact = { ...entry, key: 'build', cue: '发布流程', vector }
  expect(rank('如何交付软件', [entry, exact], vector, 1)).toEqual([exact])
  await model.close()
  expect(release).toHaveBeenCalledOnce()
})

it('ranks a close semantic match above one incidental shared adverb', () => {
  const first: MindMemEntry = {
    key: 'code', kind: 'project', cue: '之前务必编译', session: 'a', time: 1, start: 0, length: 1, seq: 1, vector: [0.5],
  }
  const second = { ...first, key: 'qa', cue: '检查服务健康状态', vector: [0.66] }
  expect(rank('上线之前需要什么', [first, second], [1], 1)).toEqual([second])
})

it('prefers rare query terms over repeated project vocabulary in the visible records', () => {
  const recent: MindMemEntry = {
    key: 'build', kind: 'project', cue: 'release report', session: 'a', time: 2, start: 0, length: 1, seq: 2,
  }
  const older = { ...recent, key: 'check', cue: 'orchid', time: 1, seq: 1 }
  const entries = [recent, { ...recent, key: 'test' }, { ...recent, key: 'run' }, older]
  expect(rank('orchid release report', entries, undefined, 1)).toEqual([older])
  expect(rank('release report', entries, undefined, 1)).toEqual([recent])
  expect(rank('?!', entries, undefined, 1)).toEqual([recent])
  expect(rank('orchid', [], undefined, 1)).toEqual([])
})
