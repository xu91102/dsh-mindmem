import { expect, it, vi } from 'vitest'
import { loadEncoder, prepareRecall, prepareSearch } from '../src/retrieval.ts'
import { prepareLinked, stemEnglish } from '../plugins/mindmem/ranking.ts'
import type { MindMemEntry } from '../src/state.ts'

function rank(task: string, entries: MindMemEntry[], vector: number[] | undefined, limit: number) {
  return prepareSearch(entries)(task, vector, limit)
}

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

it('matches the verified quote even if the cue omits it and the question uses a different inflection', () => {
  const decoy = { key: 'noise', cue: 'How did the build start?', quote: 'How did the build start?', session: 'other', seq: 1 }
  const source = { key: 'data', cue: '数据', quote: 'We import reports', session: 'work', seq: 1 }
  const rows = [decoy, source]
  const question = 'How did the importer work?'
  expect(prepareSearch(rows)(question, undefined, 1)).toEqual([decoy])
  expect(prepareRecall(rows)(question, undefined, 1)).toEqual([source])
})

it('supports adjacent evidence within one session and stops after one expansion', () => {
  const rows = [
    { key: 'a', cue: 'Fern', quote: 'Fern', session: 'a' },
    { key: 'b', cue: 'Atlas', quote: 'Atlas', session: 'b' },
    { key: 'c', cue: 'Slate', quote: 'Slate', session: 'c' },
    { key: 'd', cue: 'Cobalt', quote: 'Cobalt', session: 'b' },
    { key: 'e', cue: 'Cobalt check', quote: 'Cobalt check', session: 'b' },
  ]
  const recall = prepareRecall(rows)
  expect(recall('Atlas', undefined, 3)).toEqual([rows[1], rows[3], rows[0]])
  expect(recall('Atlas', undefined, 1)).toEqual([rows[1]])
  expect(recall('?!', undefined, 2)).toEqual(rows.slice(0, 2))
})

it('does not propagate an embedding-only match or reorder the direct search results', () => {
  const first = { key: 'a', cue: '颜色', quote: '蓝色', session: 'a', vector: [0.4] }
  const second = { key: 'b', cue: '构建', quote: '使用红杉', session: 'b', vector: [0.9] }
  const third = { key: 'c', cue: '发布', quote: '红杉要先检查', session: 'b', vector: [0.2] }
  const rows = [first, second, third]
  expect(prepareRecall(rows)('打包', [1], 2)).toEqual([second, first])
  expect(prepareRecall(rows)('构建', undefined, 2)).toEqual([second, third])
  expect(prepareSearch(rows)('构建', undefined, 2)).toEqual([second, first])
})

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

it.each([
  ['How can I troubleshoot the outage?', '故障定位请先看监控面板'],
  ['安装说明写在哪？', 'Keep docs under handbook/'],
  ['Preview schema changes', 'Run database dry runs with the local CLI'],
  ['Clean up formatting', 'Reformat with prettier'],
])('keeps cross-language evidence available to the model on %s', (task, quote) => {
  const rows = [quote, 'Use deep blue for the logo'].map((text, i) =>
    ({ quote: text, key: 'item' + i, cue: text, session: String(i) }))
  expect(prepareRecall(rows)(task, undefined, 2)).toContain(rows[0])
})

it('treats ambiguous logarithm matches as candidates only', () => {
  const quote = 'Debug via the monitoring dashboard'
  const row = { quote, key: 'trace', cue: quote, session: 'a' }
  expect(prepareRecall([row])('Explain log base 2', undefined, 1)).toEqual([row])
})

it('looks up sparse two-hop matches without rereading every indexed item on each question', () => {
  const rows = Array.from({ length: 2000 }, (_, i) => ({
    key: 'key' + i, cue: '', session: 's' + i, quote: 'Record' + i + ' maps to label' + i,
  }))
  rows[1998]!.quote = 'Label1534 is in the north archive'
  let reads = 0
  const live = new Proxy(rows, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/u.test(key)) reads++
      return Reflect.get(target, key, receiver)
    },
  })
  const recall = prepareRecall(live)
  reads = 0
  expect(recall('record1534', undefined, 4)).toEqual([rows[1534], rows[1998], rows[0], rows[1]])
  expect(reads).toBeLessThan(20)
})

it('uses current vectors, text and order even when a prior index exists', () => {
  const cache = {}
  const before = ['alpha', 'beta'].map((key, i) => ({
    key, cue: 'guide', quote: 'build', session: 's', vector: [i],
  }))
  for (const prepare of [prepareSearch, prepareRecall]) {
    expect(prepare(before, cache)('unrelated', [1], 1)[0]).toBe(before[1])
    const live = before.map((row, i) => ({ ...row, vector: [1 - i] }))
    expect(prepare(live, cache)('unrelated', [1], 1)[0]).toBe(live[0])
    live[1]!.cue = 'deploy'
    expect(prepare(live, cache)('deploy', undefined, 1)[0]).toBe(live[1])
    live.reverse()
    expect(prepare(live, cache)('deploy', undefined, 1)[0]).toBe(live[0])
  }
  const current = before.map((row, i) => ({ ...row, quote: i ? 'special' : row.quote }))
  expect(prepareRecall(before, cache)('special', undefined, 1)[0]).toBe(before[0])
  expect(prepareRecall(current, cache)('special', undefined, 1)[0]).toBe(current[1])
})

it('stems English inflections conservatively without mangling identifiers or Chinese', () => {
  expect(stemEnglish('tests')).toBe('test')
  expect(stemEnglish('testing')).toBe('test')
  expect(stemEnglish('tested')).toBe('test')
  expect(stemEnglish('builds')).toBe('build')
  expect(stemEnglish('building')).toBe('build')
  expect(stemEnglish('retries')).toBe('retry')
  expect(stemEnglish('retried')).toBe('retry')
  expect(stemEnglish('running')).toBe('run')
  expect(stemEnglish('pinned')).toBe('pin')
  expect(stemEnglish('string')).toBe('string')
  expect(stemEnglish('series')).toBe('series')
  expect(stemEnglish('snake_case')).toBe('snake_case')
  expect(stemEnglish('测试')).toBe('测试')
})

it('retains multiple datasets in RankCache LRU without thrashing', () => {
  const cache = {}
  const setA = [{ key: 'a1', cue: 'alpha', quote: 'alpha rule', session: 's1' }]
  const setB = [{ key: 'b1', cue: 'beta', quote: 'beta rule', session: 's2' }]
  prepareSearch(setA, cache)('alpha', undefined, 1)
  prepareSearch(setB, cache)('beta', undefined, 1)
  prepareLinked(setA, stemEnglish, 'matches', cache)('alpha', undefined, 1)
  prepareLinked(setB, stemEnglish, 'matches', cache)('beta', undefined, 1)
  const segment = vi.spyOn(Intl.Segmenter.prototype, 'segment')
  try {
    expect(prepareSearch(setA, cache)('alpha', undefined, 1)).toEqual(setA)
    expect(prepareSearch(setB, cache)('beta', undefined, 1)).toEqual(setB)
    expect(prepareLinked(setA, stemEnglish, 'matches', cache)('alpha', undefined, 1)).toEqual(setA)
    expect(prepareLinked(setB, stemEnglish, 'matches', cache)('beta', undefined, 1)).toEqual(setB)
    // Only the 4 query segmentations ran; none of the cached datasets were re-indexed.
    expect(segment).toHaveBeenCalledTimes(4)
  } finally {
    segment.mockRestore()
  }
})

it.each([['merge', 'merging'], ['import', 'importer'], ['build', 'building'], ['test', 'tests']])(
  'matches %s with %s across manual search, DSH and standalone clients', (cue, query) => {
    const rows = [{ key: 'a', cue: 'padding' }, { key: 'b', cue }].map(row =>
      ({ ...row, quote: row.cue, session: row.key }))
    for (const rank of [prepareSearch(rows), prepareRecall(rows), prepareLinked(rows, stemEnglish, 'matches')]) {
      expect(rank(query, undefined, 1)).toEqual([rows[1]])
    }
  },
)

it('keeps the standalone Porter implementation in sync with the pinned DSH dependency', async () => {
  const { stemmer } = await import('stemmer')
  const { stemmer: standalone } = await import('../plugins/mindmem/porter.ts')
  const words = 'deploying checked release string series dependencies axes boxes using corrected migrations runs returned running agreed caresses skies ponies cats tested happy relational disabled revival conditional electronic'.split(' ')
  expect(words.map(standalone)).toEqual(words.map(stemmer))
})
