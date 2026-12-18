import { expect, it, vi } from 'vitest'
import { localVectors, prepareSemantic, pairs, queryText, semanticPool } from '../src/semantic.ts'
import { optedOut } from '../plugins/mindmem/intent.ts'

it('checks vector order, unit normalizes each row and rejects incomplete and non-finite results', async () => {
  const post = vi.spyOn(globalThis, 'fetch')
  const embed = () => localVectors(48626, ['a', 'b'], new AbortController().signal)
  const reply = (data: unknown) => post.mockResolvedValueOnce(Response.json({ data }))
  try {
    reply([{ index: 1, embedding: [0, 4] }, { index: 0, embedding: [3, 0] }])
    expect(await embed()).toEqual([[1, 0], [0, 1]])
    expect(post).toHaveBeenCalledWith('http://127.0.0.1:48626/v1/embeddings', expect.objectContaining({ redirect: 'error' }))
    const row = { index: 0, embedding: [1, 0] }
    for (const data of [[row], [row, row], ...[[0, 0], [2], [null, 1]].map(embedding => [row, { index: 1, embedding }])]) {
      reply(data)
      await expect(embed()).rejects.toThrow()
    }
    await expect(localVectors(-3, ['a'], new AbortController().signal)).rejects.toThrow()
  } finally {
    post.mockRestore()
  }
})

it('retrieves semantic matches without a shared keyword and returns distinct original rows', () => {
  const rows = ['read the manual', 'run unit tests', 'write a note'].map((quote, i) => ({ quote, session: String(i) }))
  const rank = prepareSemantic(rows, [[0, 1], [1, 0], [0, 1]])
  expect(rank('How to verify?', [1, 0], 1)).toEqual([rows[1]])
  expect(new Set(rank('check', [1, 0], 3)).size).toBe(3)
  expect(() => rank('check', [1], 2)).toThrow()
})

it('limits context to one session, verifies result indices and reranks individual sources', async () => {
  const rows = ['map', 'route', 'directions'].map((quote, i) => ({ quote, session: i === 2 ? 'other' : 'first' }))
  expect(pairs(rows)).toEqual(['route\nmap', 'route', 'directions'])
  const rank = prepareSemantic(rows, [[1, 0], [1, 0], [1, 0]])
  const post = vi.spyOn(globalThis, 'fetch')
  const query = () => rank.rerank('how?', [1, 0], 1, 48627, new AbortController().signal)
  const hit = (index: number) => ({ index, relevance_score: index === 1 ? 0.95 : 0.01 })
  try {
    post.mockResolvedValueOnce(Response.json({ results: [hit(1), hit(0), hit(2)] }))
    expect(await query()).toEqual([rows[1]])
    post.mockResolvedValueOnce(Response.json({ results: [hit(0), hit(0), hit(2)] }))
    await expect(query()).rejects.toThrow()
  } finally { post.mockRestore() }
})

it.each([
  '这次用中文回复，只给本项目的测试命令。',
  '这次用我之前保存的验证命令，只回复命令。',
  'For this request, use plain text. Return only the build command for this project.',
  'This time, use the build rule I saved. Return only the command.',
])('keeps saved evidence available for a formatting instruction: %s', task => {
  expect(optedOut(task)).toBe(false)
})

it.each(['这次不用记忆，帮我验证一下', '本次不使用历史记忆', 'Verify without using memory.'])('respects a per-turn opt-out: %s', task => {
  expect(optedOut(task)).toBe(true)
})

it('supports explicit suppression without suppressing normal review tasks', () => {
  expect(optedOut("Don't use any saved memories")).toBe(true)
  expect(optedOut('Review memory allocation')).toBe(false)
})

it('keeps a distinctive source ahead of repeated generic replies with slightly higher cosine', () => {
  const chat = ['Thanks for letting me know', 'Thanks for telling me that', 'Thanks for letting me know', 'We moved into the new flat']
  const rows = chat.map((quote, i) => ({ quote, session: String(i) }))
  const rank = prepareSemantic(rows, [[0.85, 0.527], [0.85, 0.527], [0.85, 0.527], [0.8, -0.6]])
  expect(rank('When was relocation?', [1, 0], 1)).toEqual([rows[3]])
})

it.each([false, true])('does not prefer first-person reports at equal retrieval scores, compact %s', compact => {
  const rows = ['Project facts are documented.', 'I just checked the report.', '我们最近刚完成了验证。']
    .map((quote, i) => ({ quote, session: String(i), speaker: 'Pat' }))
  for (const order of [rows, rows.toReversed()]) {
    const rank = prepareSemantic(order, [[1], [1], [1]], undefined, compact)
    expect(rank('status', [1], 3)).toEqual(order)
  }
})

it('embeds the original named question once and never invents a first-person speaker', async () => {
  const rows = [
    { quote: 'Nora: That was nice!', speaker: 'Nora', session: 'one' },
    { quote: 'Nora: I kayaked.', speaker: 'Nora', session: 'two' },
  ]
  const seen: string[] = []
  const post = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    const { input } = JSON.parse(String(init?.body)) as { input: string[] }
    seen.push(...input)
    return Response.json({ data: input.map((text, index) => ({
      index, embedding: text.includes('kayaked') || text.endsWith('What was my hobby?') ? [0, 1]
        : text.endsWith("What was Nora's hobby?") ? [0.6, 0.8] : [1, 0],
    })) })
  })
  try {
    const result = await semanticPool(48626, rows, "What was Nora's hobby?", 1, 4096, new AbortController().signal)
    expect(seen.filter(s => s.startsWith('Instruct:'))).toEqual([
      queryText("What was Nora's hobby?"),
    ])
    expect(result).toEqual([rows[1]])
  } finally { post.mockRestore() }
})

it('does not credit a speaker for a substring inside a different name', () => {
  const rows = ['Jamie', 'Sam'].map(speaker => ({ speaker, session: 'same', quote: speaker + ': All clear.' }))
  const rank = prepareSemantic(rows, [[1, 0], [0.95, 0.312]])
  expect(rank('Did Samantha call?', [1, 0], 1)).toEqual([rows[0]])
})

it('indexes a quote once and never sends concatenated sessions in compact mode', async () => {
  const rows = ['prior', 'now', 'now'].map(quote => ({ session: 'one', quote }))
  const seen: string[] = []
  const post = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    const { input } = JSON.parse(String(init?.body)) as { input: string[] }
    seen.push(...input)
    return Response.json({ data: input.map((_, index) => ({ index, embedding: [1, 0] })) })
  })
  const signal = new AbortController().signal
  try {
    expect(await semanticPool(48626, rows, 'task', 3, 2, signal, undefined, true)).toBeUndefined()
    expect(seen).toEqual([])
    const hits = await semanticPool(48626, rows, 'task', 3, 4096, signal, undefined, true)
    expect(new Set(hits)).toEqual(new Set(rows))
    expect(seen).toEqual(['prior', 'now', queryText('task')])
  } finally { post.mockRestore() }
})

it('keeps strong evidence and prefers full shorter quotes at the compact cutoff', () => {
  const rows = ['Detailed '.repeat(100), 'Survey '.repeat(90), 'Summary', 'Other']
    .map((quote, i) => ({ session: String(i), quote }))
  const rank = prepareSemantic(rows, [[1, 0], [0.66, 0.75], [0.65, 0.76], [0, 1]], undefined, true)
  expect(rank('topic', [1, 0], 2)).toEqual([rows[0], rows[2]])
})

it('uses neighboring relevance only inside a compact index session', () => {
  const rows = ['Different', 'Related', 'Topic'].map((quote, i) => ({ session: i ? 'one' : 'two', quote }))
  const rank = prepareSemantic(rows, [[0.7, 0.714], [0.7, 0.714], [1, 0]], undefined, true)
  expect(rank('details', [1, 0], 2)).toEqual([rows[2], rows[1]])
})

it('separates long inputs without cutting a record or losing its original ordering', async () => {
  const inputs = ['a'.repeat(4400), 'b'.repeat(4400), 'c'.repeat(9000), 'd']
  const seen: string[][] = []
  const post = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    const { input } = JSON.parse(String(init?.body)) as { input: string[] }
    seen.push(input)
    return Response.json({ data: input.map((_, index) => ({ index, embedding: [0, 1] })) })
  })
  try {
    await localVectors(48626, inputs, new AbortController().signal)
    expect(seen).toEqual(inputs.map(text => [text]))
  } finally { post.mockRestore() }
})

it('forwards semanticModel and RankCache in semanticPool without re-indexing unchanged rows', async () => {
  const { createVectorCache, semanticPool } = await import('../src/semantic.ts')
  const models: string[] = []
  const post = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as { model: string; input: string[] }
    models.push(body.model)
    return Response.json({ data: body.input.map((_, index) => ({ index, embedding: [1, 0] })) })
  })
  const cache = createVectorCache()
  const rankCache = {}
  const rows = [
    { key: 'build', cue: 'pnpm', quote: 'Build uses pnpm', session: 's1' },
    { key: 'test', cue: 'vitest', quote: 'Run vitest', session: 's2' },
  ]
  try {
    await semanticPool(48626, rows, 'pnpm?', 1, 4096, AbortSignal.timeout(1000), undefined, true, undefined, cache, 'Custom-Embed-1', rankCache)
    const segment = vi.spyOn(Intl.Segmenter.prototype, 'segment')
    try {
      await semanticPool(48626, rows, 'vitest?', 1, 4096, AbortSignal.timeout(1000), undefined, true, undefined, cache, 'Custom-Embed-1', rankCache)
      expect(models).toEqual(['Custom-Embed-1', 'Custom-Embed-1'])
      expect(segment.mock.calls.map(c => c[0])).toEqual(['vitest?'])
    } finally { segment.mockRestore() }
  } finally { post.mockRestore() }
})
