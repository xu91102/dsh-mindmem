import { expect, it, vi } from 'vitest'
import { localVectors, prepareSemantic, pairs, queryText, semanticPool } from '../src/semantic.ts'
import { intent, optedOut } from '../plugins/mindmem/intent.ts'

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

it('uses prior intent only for continuations and supports explicit suppression', () => {
  expect(intent('继续', ['编译一下']).needs).toEqual(['build'])
  expect(intent('review this', ['编译一下']).needs).toEqual(['review'])
  expect(optedOut("Don't use any saved memories")).toBe(true)
  expect(optedOut('Review memory allocation')).toBe(false)
})

it('keeps a distinctive source ahead of repeated generic replies with slightly higher cosine', () => {
  const chat = ['Thanks for letting me know', 'Thanks for telling me that', 'Thanks for letting me know', 'We moved into the new flat']
  const rows = chat.map((quote, i) => ({ quote, session: String(i) }))
  const rank = prepareSemantic(rows, [[0.85, 0.527], [0.85, 0.527], [0.85, 0.527], [0.8, -0.6]])
  expect(rank('When was relocation?', [1, 0], 1)).toEqual([rows[3]])
})

it('prefers the named speaker’s firsthand account to a follow-up about the same event', () => {
  const rows = ['Pat: Did you attend the design workshop?', 'Pat: I attended the design workshop last Monday.']
    .map(quote => ({ quote, speaker: 'Pat', session: 'room' }))
  const rank = prepareSemantic(rows, [[1, 0], [1, 0]])
  expect(rank('Which training did Pat join?', [1, 0], 1)).toEqual([rows[1]])
})

it('credits a direct project account without a speaker label', () => {
  const rows = ['Can somebody check that again?', 'I just checked the report.']
    .map(quote => ({ quote, session: 'project' }))
  expect(prepareSemantic(rows, [[1], [1]])('status', [1], 1)).toEqual([rows[1]])
})

it('embeds a named question and its first-person wording without changing the retrieved quotes', async () => {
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
        : text.endsWith("What was Nora's hobby?") ? [0.8, 0.6] : [1, 0],
    })) })
  })
  try {
    const result = await semanticPool(48626, rows, "What was Nora's hobby?", 1, 4096, new AbortController().signal)
    expect(seen.filter(s => s.startsWith('Instruct:'))).toEqual([
      queryText("What was Nora's hobby?"), queryText('What was my hobby?'),
    ])
    expect(result).toEqual([rows[1]])
  } finally { post.mockRestore() }
})

it('does not credit a speaker for a substring inside a different name', () => {
  const rows = ['Jamie', 'Sam'].map(speaker => ({ speaker, session: 'same', quote: speaker + ': All clear.' }))
  const rank = prepareSemantic(rows, [[1, 0], [0.95, 0.312]])
  expect(rank('Did Samantha call?', [1, 0], 1)).toEqual([rows[0]])
})
