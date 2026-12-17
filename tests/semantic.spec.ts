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

it('ranks intact relevant turns and bounds local question inputs', async () => {
  const { localEvidencePool } = await import('../research/legacy-evidence/local.ts')
  const rows = ['What about the trail?', 'I walked the trail yesterday.', 'weather'].map((quote, i) => ({ quote, session: String(i) }))
  const post = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    const { input } = JSON.parse(String(init?.body)) as { input: string[] }
    return Response.json({ data: input.map((s, index) => ({ index, embedding: s.includes('trail') ? [0, 1] : [1, 0] })) })
  })
  const ask = (bytes: number, entries = rows) =>
    localEvidencePool(48626, entries, 'When did I walk the trail?', 2, bytes, new AbortController().signal)
  try {
    expect(await ask(8)).toBeUndefined()
    expect(post).not.toHaveBeenCalled()
    expect(await ask(1024)).toEqual([rows[1], rows[0]])
    expect(await ask(1024, rows.slice(2))).toEqual([])
  } finally { post.mockRestore() }
})

it('follows rare references through verified originals even when the last hop is not a semantic match', async () => {
  const bridge = ['Receipt WF-912 uses record LOG-35.', 'Group B7-23 owns receipt WF-912.', 'LOG-35 goes to the east annex.']
  const rows = [...Array.from({ length: 12 }, (_, i) => 'Receipt storage ' + i), ...bridge]
    .map((quote, i) => ({ quote, session: String(i) }))
  const post = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    const { input } = JSON.parse(String(init?.body)) as { input: string[] }
    return Response.json({ data: input.map((s, index) => ({ index, embedding: bridge.includes(s) ? [0, 1] : [1, 0] })) })
  })
  try {
    const { localEvidencePool } = await import('../research/legacy-evidence/local.ts')
    const search = (key: string) => localEvidencePool(48626, rows, 'Where are receipts for ' + key + '?', 6, 4096, AbortSignal.timeout(1000))
    const hits = await search('b7-23')
    expect(new Set(hits).size).toBe(6)
    expect(hits?.map(r => r.quote)).toEqual(expect.arrayContaining(bridge))
    expect(await search('B7-234')).toEqual(rows.slice(0, 6))
  } finally { post.mockRestore() }
})

it('caps traversals, ignores hubs and keeps the leading semantic records when there are cycles', async () => {
  const { linkedEvidence } = await import('../research/legacy-evidence/links.ts')
  const leading = ['result 1', 'result 2', 'result 3', 'result 4', 'result 5', 'result 6']
  const edges = ['ABC-25 loops to LOG-35', 'LOG-35 maps to ABC-25 and WF-999', 'WF-999 uses QR-220', 'QR-220 uses OP-439']
  const rows = [...leading, ...edges].map(quote => ({ quote: 'TEAM-11 ' + quote }))
  expect(linkedEvidence('TEAM-11', rows, 6)).toEqual(rows.slice(0, 6))
  expect(linkedEvidence('ABC-25', rows, 6)).toEqual([...rows.slice(6, 9), ...rows.slice(0, 3)])
  expect(linkedEvidence('ABC-25', rows, 1)).toEqual(rows.slice(0, 1))
})

it('keeps named handoffs in a compact local read, without following partial names or changing ordinary reads', async () => {
  const { localEvidencePool } = await import('../research/legacy-evidence/local.ts')
  const rows = [...Array.from({ length: 22 }, (_, i) => 'Briar Creek: shipment ' + i),
    'Briar: routing is handled by Meadow Hall.', 'Meadow Hall: handoffs go to the south office.']
    .map((quote, i) => ({ quote, session: String(i) }))
  const post = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    const { input } = JSON.parse(String(init?.body)) as { input: string[] }
    return Response.json({ data: input.map((s, index) => ({ index, embedding: s.startsWith('Meadow') ? [0, 1] : [1, 0] })) })
  })
  try {
    const ask = (adaptive: boolean) => localEvidencePool(48626, rows, 'Which office handles Briar?', 20, 8192, AbortSignal.timeout(2000), adaptive)
    const selected = await ask(true)
    expect(selected).toContain(rows.at(-1))
    expect(selected).toContain(rows.at(-2))
    expect(selected!.length).toBeLessThan(20)
    expect((await ask(false))!.length).toBe(20)
  } finally { post.mockRestore() }
})

it('keeps evidence for a historical change and the first description of linked subjects', async () => {
  const { adaptiveRead } = await import('../research/legacy-evidence/adaptive.ts')
  const rows = Array.from({ length: 22 }, (_, i) => ({ quote: 'Memo ' + i }))
  expect(adaptiveRead('Where was the lab originally and where is it now?', rows, 20)).toContain(rows[16])
  expect(adaptiveRead('最初和现在的实验室在哪里？', rows, 10)).toHaveLength(10)
  const intro = { quote: 'Stone Orchard: An inspection service in Bristol.' }
  const notes = [{ quote: 'Parcels: inspected by Stone Orchard.' },
    ...rows.map(r => ({ quote: 'Stone Orchard: ' + r.quote })), intro]
  expect(adaptiveRead('Where does Parcels get inspected?', notes, 6, [intro, ...notes.slice(0, -1)])).toContain(intro)
})

it('connects titled evidence without a network call when the question anchors a known subject', async () => {
  const { localEvidencePool } = await import('../research/legacy-evidence/local.ts')
  const rows = ['Solaris: spare parts are supplied by Northwind.',
    'Northwind: our dispatch office is in Ghent.', 'Northwind: deliveries arrive on Sundays.',
    'Sol: this separate department is in Madrid.', 'Sol: report requests to Erik.',
    'Solaris: our invoices are due on Monday.'].map((quote, i) => ({ quote, session: String(i) }))
  const post = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  try {
    const selected = await localEvidencePool(48626, rows, 'Where is the dispatch office of the supplier for Solaris?',
      2, 4096, AbortSignal.timeout(1000), true, true)
    expect(new Set(selected)).toEqual(new Set(rows.slice(0, 2)))
    expect(post).not.toHaveBeenCalled()
  } finally { post.mockRestore() }
})

it('uses repeated names to join a prior location with the current one, falling back on ambiguous evidence', async () => {
  const { localEvidencePool } = await import('../research/legacy-evidence/local.ts')
  const rows = ['Redwood now ships from Bern.', 'Redwood first shipped from Cairo.', 'We opened the Redwood project.',
    'Drift now ships from Lima.', 'Drift first shipped from Paris.', 'We opened the Drift project.']
    .map((quote, i) => ({ quote, session: String(i) }))
  const post = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  try {
    const ask = (q: string, budget = 4096) => localEvidencePool(48626, rows, q, 6, budget, AbortSignal.timeout(1000), true, true)
    expect(await ask('Where does the site formerly in Cairo ship from now?')).toEqual(expect.arrayContaining(rows.slice(0, 2)))
    expect(await ask('Where is Redwood?', 3)).toBeUndefined()
    expect(post).not.toHaveBeenCalled()
    await expect(ask('Who is the treasurer?')).rejects.toThrow('offline')
  } finally { post.mockRestore() }
})

it('retains evidence about both requested events and leaves unrelated entries out of the read', async () => {
  const { structuredRead } = await import('../research/legacy-evidence/structured.ts')
  const rows = ['Elm rolled out a new feature.', 'Elm completed certification.', 'Elm passed final inspection.',
    'Laurel passed final inspection.'].map(quote => ({ quote }))
  expect(structuredRead(rows, 'How long between certification and inspection of Elm?', 8)).toEqual(rows.slice(1, 3))
  expect(structuredRead(rows, 'What happened at Acme?', 8)).toBeUndefined()
  const labels = ['Sales: One.', 'Accounts: Two.', 'Logistics: Three.'].map(quote => ({ quote }))
  expect(structuredRead(labels, 'Who booked one flight?', 6)).toBeUndefined()
})

it('keeps introductions of subjects with distinct qualifiers even when they share the same short name', async () => {
  const { structuredRead } = await import('../research/legacy-evidence/structured.ts')
  const rows = ['Aster (division): a branch based in Tallinn.', 'Aster (division): manufactures sensors.',
    'Aster (company): an independent business based in Krakow.', 'Cobalt: handles all deliveries for Aster.']
    .map(quote => ({ quote }))
  expect(new Set(structuredRead(rows, 'Where are the two Aster locations?', 2))).toEqual(new Set([rows[0], rows[2]]))
})

it('keeps both sides of a titled handoff intact without filling the budget with unrelated subjects', async () => {
  const { focusedRead, structuredRead } = await import('../research/legacy-evidence/structured.ts')
  const rows = ['Mallow: dispatch moved to Crane Point.', 'Crane Point: arrivals use gate 4, by the west pier.',
    ...Array.from({ length: 24 }, (_, i) => 'Mallowfield ' + i + ': holiday schedule.')].map((quote, id) => ({ quote, id }))
  const task = 'Which gate does Mallow dispatch use?'
  expect(structuredRead(rows, task, 20)).toHaveLength(19)
  const hits = focusedRead(rows, task, 20)
  expect(new Set(hits)).toEqual(new Set(rows.slice(0, 2)))
})

it('keeps every distinct reference from a single handoff, including a later title with no matching terms', async () => {
  const { focusedRead } = await import('../research/legacy-evidence/structured.ts')
  const rows = ['Kestrel: pass the parcel to North Dock or Maple Pier.', 'North Dock: afternoon collections.',
    'Maple Pier: mornings only.', 'Parcel Hall: a former sorting station.'].map(quote => ({ quote }))
  const hits = focusedRead(rows, 'Where can Kestrel send a parcel?', 3)
  expect(new Set(hits)).toEqual(new Set(rows.slice(0, 3)))
})

it('keeps the dispatch and destination originals without reading a long list of same-title updates', async () => {
  const { localEvidencePool } = await import('../research/legacy-evidence/local.ts')
  const { focusedRead } = await import('../research/legacy-evidence/structured.ts')
  const rows = ['Mallow: dispatch moved to Crane Point.', 'Crane Point: arrivals use gate 4, by the west pier.',
    ...Array.from({ length: 20 }, (_, i) => 'Mallow: ' + 'packaging guidelines '.repeat(30) + i)].map(quote => ({ quote, session: 'team' }))
  const task = 'Which gate does Mallow dispatch use?'
  expect(focusedRead(rows, task, 20)).toEqual(rows.slice(0, 3))
  const selected = await localEvidencePool(48626, rows, task, 20, 16384, AbortSignal.timeout(1000), true, true)
  expect(selected).toEqual(rows.slice(0, 2))
})

it('caches embedded quotes per plugin instance and bounds LRU cache size', async () => {
  const { createVectorCache, localEvidencePool, semanticPool } = await import('../research/legacy-evidence/local.ts')
  const batches: string[][] = []
  const post = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    const { input } = JSON.parse(String(init?.body)) as { input: string[] }
    batches.push(input)
    return Response.json({ data: input.map((s, index) => ({ index, embedding: s.includes('pnpm') ? [0, 1] : [1, 0] })) })
  })
  try {
    const cache = createVectorCache()
    const rows = [
      { quote: 'Build uses pnpm', session: 's1' },
      { quote: 'Theme is blue', session: 's2' },
    ]
    await localEvidencePool(48626, rows, 'Which package manager?', 2, 4096, AbortSignal.timeout(1000), false, false, cache)
    await localEvidencePool(48626, rows, 'What build tool?', 2, 4096, AbortSignal.timeout(1000), false, false, cache)
    expect(batches[0]).toHaveLength(4)
    expect(batches[1]).toEqual([
      'Instruct: Retrieve conversation turns containing facts needed to answer the question about the people, events or project.\nQuery: What build tool?',
      'What build tool?',
    ])
    await semanticPool(48626, rows, 'What theme?', 2, 4096, AbortSignal.timeout(1000), undefined, true, undefined, cache)
    expect(batches[2]).toEqual([
      'Instruct: Retrieve conversation turns containing facts needed to answer the question about the people, events or project.\nQuery: What theme?',
    ])

    const large = Array.from({ length: 2100 }, (_, i) => ({ quote: 'unique-' + i, session: 's' }))
    await localEvidencePool(48626, large, 'unique-1', 2, 262144, AbortSignal.timeout(1000), false, false, cache)
    expect(cache.size).toBeLessThanOrEqual(2048)
  } finally { post.mockRestore() }
})

it('clears and recovers VectorCache automatically if the embedding dimension changes on the same port', async () => {
  const { createVectorCache, localEvidencePool } = await import('../research/legacy-evidence/local.ts')
  let dim = 2
  const post = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    const { input } = JSON.parse(String(init?.body)) as { input: string[] }
    return Response.json({
      data: input.map((text, index) => ({
        index,
        embedding: Array.from({ length: dim }, (_, d) => d === 0 ? (text.includes('pnpm') ? 1 : 0) : 0.1),
      })),
    })
  })
  try {
    const cache = createVectorCache()
    const rows = [{ quote: 'Build uses pnpm', session: 's1' }]
    await localEvidencePool(48626, rows, 'pnpm?', 1, 4096, AbortSignal.timeout(1000), false, false, cache)
    dim = 4
    const hits = await localEvidencePool(48626, rows, 'Which pnpm package manager?', 1, 4096, AbortSignal.timeout(1000), false, false, cache)
    expect(hits).toEqual(rows)
    expect(cache.values().next().value).toHaveLength(4)

    dim = 6
    await localEvidencePool(48626, [{ quote: 'Cache tier', session: 's2' }], 'cache tier?', 1, 4096, AbortSignal.timeout(1000), false, false, cache)
    const combined = await localEvidencePool(48626, [rows[0]!, { quote: 'Cache tier', session: 's2' }], 'Which pnpm package manager?', 2, 4096, AbortSignal.timeout(1000), false, false, cache)
    expect(combined).toHaveLength(2)
    expect([...cache.values()].every(vector => vector.length === 6)).toBe(true)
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
