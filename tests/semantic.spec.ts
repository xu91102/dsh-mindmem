import { expect, it, vi } from 'vitest'
import { localVectors, prepareSemantic, pairs } from '../src/semantic.ts'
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
