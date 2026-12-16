import { mkdtempSync, readFileSync, mkdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import Commands from '@deepseek-ai/dsh-commands'
import { createUserMessage, HarnessError } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import Query from '@deepseek-ai/dsh-session-query-sqlite'
import Storage from '@deepseek-ai/dsh-storage'
import * as domains from '@deepseek-ai/dsh-storage-domain'
import * as sqlite from '@deepseek-ai/dsh-storage-sqlite/src/index.ts'
import type {} from '@deepseek-ai/dsh-tools'
import { detectStaleFiles, observeToolEvent, resolveSafeFileRefs, type TurnTrace } from '../src/post-turn.ts'
import * as memory from '../src/index.ts'
import { MockAdapter, textResponse, toolCallResponse } from './fixtures/mock-adapter.ts'

const baseConfig: memory.Config = {
  consolidateEvery: 10,
  consolidationWindow: 20,
  maxEvidence: 16,
  recentTurns: 10,
  role: 'DSH',
  modelDirectory: '',
  maxCandidates: 12,
  maxAgeMs: 86400000,
  maxEntries: 24,
  maxInputBytes: 16384,
  maxContextBytes: 4096,
  maxTokens: 512,
  timeoutMs: 5000,
  postTurnLessons: true,
}

async function createEnv(
  replies: (string | ReturnType<typeof textResponse> | ReturnType<typeof toolCallResponse>)[],
  overrides: Partial<memory.Config> = {},
) {
  const dir = mkdtempSync(join(tmpdir(), 'mindmem-postturn-'))
  const ctx = new Context()
  onTestFinished(async () => {
    await ctx.fiber.dispose()
    rmSync(dir, { recursive: true, force: true })
  })
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true, tools: { mode: 'native' } })
  await ctx.plugin(AgentLoop, {})
  await ctx.plugin(Commands)
  await ctx.plugin(Query, { path: ':memory:', openAt: 'never' })
  await ctx.plugin(Storage)
  await ctx.plugin(sqlite, { path: ':memory:' })
  await ctx.plugin(domains, { backend: 'sqlite' })
  const adapter = new MockAdapter(replies.map(entry =>
    typeof entry === 'string' && entry !== 'hang' ? textResponse(entry) : entry))
  ctx.llm.registerAdapter(['mock'], adapter)
  await ctx.plugin(memory, { ...baseConfig, ...overrides })

  async function send(id: string, text: string, workspace = dir) {
    const { agent } = await ctx.agents.create({
      sessionId: SessionId(id),
      agentOptions: { provider: 'mock', model: 'mock' },
      meta: { cwd: workspace },
    })
    agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
    await agent.whenIdle()
    const events = agent.session.snapshotEvents()
    return {
      agent,
      events,
      mindmem: events.flatMap(event => event.type === 'user/message' && event.data.source.kind === 'mindmem'
        ? event.data.content.flatMap(block => block.type === 'text' ? [block.text] : [])
        : []),
    }
  }

  return { ctx, dir, adapter, send }
}

function registerShellTool(ctx: Context, handler: (cmd: string) => Promise<string> | string) {
  ctx.tools.register({
    name: 'run_shell',
    description: 'Run a shell command in tests',
    parameters: {
      type: 'object',
      properties: { cmd: { type: 'string' } },
      required: ['cmd'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'string' },
      render: (_args: unknown, value: unknown) => [{ type: 'text', text: String(value) }],
    },
    execute: async (args: unknown) => handler((args as { cmd: string }).cmd),
  })
}

it('validates postTurnLessons as boolean in plugin config', async () => {
  await expect(createEnv([], { postTurnLessons: 'yes' as unknown as boolean })).rejects.toThrow('postTurnLessons')
})

it('AC-1: captures execution-backed lesson after error->fix->pass loop on empty store and recalls cleanly across sessions', async () => {
  const quote = 'running node:sqlite tests requires --experimental-sqlite on this worker'
  let observedToolSeqs: number[] = []

  const { ctx, adapter, send } = await createEnv([])
  registerShellTool(ctx, (cmd) => {
    if (!cmd.includes('--experimental-sqlite')) {
      throw new HarnessError('ERR_UNKNOWN_BUILTIN_MODULE: node:sqlite requires --experimental-sqlite', 'SHELL_FAILED')
    }
    return 'PASS 12/12 tests'
  })

  // Script responses dynamically after observing exact tool/result seqs from the turn.
  const originalStream = adapter.stream.bind(adapter)
  let stage = 0
  vi.spyOn(adapter, 'stream').mockImplementation(async function* (options) {
    if (options.purpose !== 'mindmem') {
      if (stage === 0) { stage++; yield* toolCallResponse('c1', 'run_shell', { cmd: 'node test.mjs' }); return }
      if (stage === 1) { stage++; yield* toolCallResponse('c2', 'run_shell', { cmd: 'node --experimental-sqlite test.mjs' }); return }
      if (stage === 2) { stage++; yield* textResponse('All tests passed. Note: ' + quote + '.'); return }
      if (stage === 3) { stage++; yield* textResponse('OK'); return }
      stage++
      yield* textResponse('OK')
      return
    }
    const body = options.messages[0]!.content[0]!
    if (body.type === 'text' && body.text.includes('toolSteps')) {
      const payload = JSON.parse(body.text) as { toolSteps: { seq: number; type: string; isError: boolean }[] }
      observedToolSeqs = payload.toolSteps.map(step => step.seq)
      expect(observedToolSeqs).toHaveLength(4)
      yield* textResponse(JSON.stringify({
        decision: 'store',
        lesson: {
          key: 'lesson:node-sqlite-flag',
          slot: 'project.pitfalls',
          cue: 'node:sqlite test flag',
          quote,
          filePaths: ['test.mjs'],
          evidenceSeqs: [observedToolSeqs[1], observedToolSeqs[3]],
        },
      }))
      return
    }
    if (body.type === 'text' && body.text.includes('How do I run node:sqlite')) {
      yield* textResponse(JSON.stringify({ tau: 'Pass --experimental-sqlite', S: ['lesson:node-sqlite-flag'], V: [] }))
      return
    }
    yield* originalStream(options)
  })

  const turn1 = await send('task-1', 'Run the unit tests and let me know if anything fails.')
  expect(turn1.events.at(-1)).toMatchObject({ type: 'turn/end', data: { reason: { kind: 'completed' } } })

  await vi.waitFor(async () => {
    const listed = (await send('list-' + Math.random().toString(36).slice(2), 'memory list')).mindmem.join('')
    expect(listed).toContain(quote)
    expect(listed).toContain('"source":"execution"')
    expect(listed).toContain(`"evidenceSeqs":[${observedToolSeqs.join(',')}]`)
  })

  const recalled = await send('ask-next', 'How do I run node:sqlite tests here?')
  expect(recalled.mindmem.join('')).toContain(quote)
  expect(recalled.mindmem.join('')).toContain('"filesUnverified":true')
  expect(recalled.mindmem.join('')).toContain('"failedCommand":"node test.mjs"')
  expect(recalled.mindmem.join('')).toContain('"verifiedCommand":"node --experimental-sqlite test.mjs"')
  expect(recalled.mindmem.join('')).toContain('"source":"execution"')
})

it.each([
  'Remember: use yarn for this release.',
  'Remember: use yarn. Cancel that request.',
  'Remember: cancel that request. Run yarn build.',
  'Remember: Never mind. Run tests.',
  '记住：撤回刚才的请求。用 yarn 构建。',
  '请记住：算了。还是帮我打个包。',
  'Remember: my home address is 123 Main Street.',
])('keeps excluded declarations out of execution learning after a successful tool call: %s', async task => {
  const env = await createEnv([], { autoExtract: true })
  const quote = 'Use yarn for builds'
  let calls = 0
  let reflections = 0
  registerShellTool(env.ctx, () => { calls++; return 'passed' })
  vi.spyOn(env.adapter, 'stream').mockImplementation(async function* (o) {
    if (o.purpose === 'mindmem') {
      const frame = JSON.parse((o.messages[0]!.content[0] as { text: string }).text)
      if (!frame.toolSteps) return yield* textResponse('{"decision":"skip"}')
      reflections++
      return yield* textResponse(JSON.stringify({ decision: 'store',
        lesson: { key: 'lesson:build', cue: 'build', quote, evidenceSeqs: [frame.toolSteps.at(-1).seq] } }))
    }
    if (!calls) return yield* toolCallResponse('build', 'run_shell', { cmd: 'yarn build' })
    yield* textResponse(quote)
  })
  await memory.whenPublished((await env.send('build', task)).agent.session)
  expect(calls).toBe(1)
  expect((await env.send('list', 'memory list')).mindmem.join('')).toContain('No verified')
  expect(reflections).toBe(0)
})

it('AC-2: triggers zero post-turn calls on chat-only, failed, aborted, interrupted, error-only tool, and steered-refusal turns', async () => {
  // 1) Chat-only turn (no tool calls)
  const chatEnv = await createEnv(['Hello there!', 'ok'])
  await chatEnv.send('chat', 'Explain what a mutex does.')
  await new Promise(resolve => setTimeout(resolve, 40))
  expect(chatEnv.adapter.requests.filter(r => r.purpose === 'mindmem')).toHaveLength(0)

  // 2) Failed tool turn (tool fails and turn errors before any passing tool result)
  const failEnv = await createEnv([toolCallResponse('c1', 'run_shell', { cmd: 'bad' })])
  registerShellTool(failEnv.ctx, () => { throw new HarnessError('boom', 'FAIL') })
  const hFail = await failEnv.ctx.agents.create({
    sessionId: SessionId('fail-turn'), agentOptions: { provider: 'mock', model: 'mock' }, meta: { cwd: failEnv.dir },
  })
  hFail.agent.followup(createUserMessage({ content: [{ type: 'text', text: 'Run bad command' }], source: { kind: 'user' } }))
  await hFail.agent.whenIdle()
  expect(hFail.agent.session.snapshotEvents().at(-1)).toMatchObject({ type: 'turn/end', data: { reason: { kind: 'error' } } })
  expect(failEnv.adapter.requests.filter(r => r.purpose === 'mindmem')).toHaveLength(0)

  // 3) Tool fails -> only passing result absent (`isError: true` only), assistant completes
  const errOnlyEnv = await createEnv([
    toolCallResponse('c1', 'run_shell', { cmd: 'bad' }),
    'Command failed; try fixing config.',
    'OK',
  ])
  registerShellTool(errOnlyEnv.ctx, () => { throw new HarnessError('failed exit 1', 'FAIL') })
  await errOnlyEnv.send('err-only', 'Check build status.')
  await new Promise(resolve => setTimeout(resolve, 40))
  expect(errOnlyEnv.adapter.requests.filter(r => r.purpose === 'mindmem')).toHaveLength(0)

  // 4) Aborted turn with passing tool execution
  const abortEnv = await createEnv([toolCallResponse('c1', 'run_shell', { cmd: 'ok' }), 'hang'])
  registerShellTool(abortEnv.ctx, () => 'ok')
  const hAbort = await abortEnv.ctx.agents.create({
    sessionId: SessionId('abort-turn'), agentOptions: { provider: 'mock', model: 'mock' }, meta: { cwd: abortEnv.dir },
  })
  hAbort.agent.followup(createUserMessage({ content: [{ type: 'text', text: 'Check something slow' }], source: { kind: 'user' } }))
  await vi.waitFor(() => expect(abortEnv.adapter.requests).toHaveLength(2))
  hAbort.agent.cancel({ kind: 'user' })
  await hAbort.agent.whenIdle()
  expect(hAbort.agent.session.snapshotEvents().at(-1)).toMatchObject({ type: 'turn/end', data: { reason: { kind: 'aborted' } } })
  expect(abortEnv.adapter.requests.filter(r => r.purpose === 'mindmem')).toHaveLength(0)

  // 5) Steered sensitive / opt-out message on step >= 2 suppresses post-turn capture
  const steerEnv = await createEnv([
    toolCallResponse('c1', 'run_shell', { cmd: 'ok' }),
    'Pass --strict next time.',
  ])
  const toolEntered = Promise.withResolvers<void>()
  const releaseTool = Promise.withResolvers<void>()
  registerShellTool(steerEnv.ctx, async () => {
    toolEntered.resolve()
    await releaseTool.promise
    return 'passed cleanly'
  })
  const hSteer = await steerEnv.ctx.agents.create({
    sessionId: SessionId('steer-turn'), agentOptions: { provider: 'mock', model: 'mock' }, meta: { cwd: steerEnv.dir },
  })
  hSteer.agent.followup(createUserMessage({ content: [{ type: 'text', text: 'Run checks' }], source: { kind: 'user' } }))
  await toolEntered.promise
  hSteer.agent.steer(createUserMessage({ content: [{ type: 'text', text: '请不要记住这件事' }], source: { kind: 'user' } }))
  releaseTool.resolve()
  await hSteer.agent.whenIdle()
  await new Promise(resolve => setTimeout(resolve, 40))
  expect(steerEnv.adapter.requests.filter(r => r.purpose === 'mindmem')).toHaveLength(0)

  // 6) Interrupted assistant message (`interrupted: true` emitted when stream is cancelled after partial text)
  const intEnv = await createEnv([])
  registerShellTool(intEnv.ctx, () => 'ok')
  const streamReady = Promise.withResolvers<void>()
  vi.spyOn(intEnv.adapter, 'stream').mockImplementation(async function* (options) {
    const toolCount = options.messages.filter(m => m.role === 'tool').length
    if (toolCount === 0) { yield* toolCallResponse('i1', 'run_shell', { cmd: 'ok' }); return }
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'Partial interrupted answer: pass --strict.' }
    streamReady.resolve()
    await new Promise((_resolve, reject) => {
      options.signal?.addEventListener('abort', () => reject(new Error('interrupted')), { once: true })
    })
  })
  const hInt = await intEnv.ctx.agents.create({
    sessionId: SessionId('interrupted-turn'), agentOptions: { provider: 'mock', model: 'mock' }, meta: { cwd: intEnv.dir },
  })
  hInt.agent.followup(createUserMessage({ content: [{ type: 'text', text: 'Run checks interrupted' }], source: { kind: 'user' } }))
  await streamReady.promise
  hInt.agent.cancel({ kind: 'user' })
  await hInt.agent.whenIdle()
  expect(intEnv.adapter.requests.filter(r => r.purpose === 'mindmem')).toHaveLength(0)
})

it('AC-3: enforces lesson: prefix, verbatim assistant substring, non-sensitive seqs, and redacts sensitive tool output', async () => {
  const quote = 'use pnpm test:unit instead of raw vitest'
  const env = await createEnv([])
  let callIndex = 0
  registerShellTool(env.ctx, (cmd) => {
    callIndex++
    if (cmd.includes('secret')) return 'OPENAI_API_KEY=sk-proj-secret1234567890'
    return 'unit tests passed'
  })

  const proposals: unknown[] = [
    // 1) Forbidden non-lesson: key
    { decision: 'store', lesson: { key: 'project-rule', slot: 'project.pitfalls', cue: 'bad', quote, evidenceSeqs: [4, 5] } },
    // 2) Forbidden global: key
    { decision: 'store', lesson: { key: 'global:rule', slot: 'project.pitfalls', cue: 'bad', quote, evidenceSeqs: [4, 5] } },
    // 3) Hallucinated quote not in assistant.text
    { decision: 'store', lesson: { key: 'lesson:fake', slot: 'project.pitfalls', cue: 'fake', quote: 'invented substring', evidenceSeqs: [4, 5] } },
    // 4) References redacted secret tool result seq or missing seq
    { decision: 'store', lesson: { key: 'lesson:sec', slot: 'project.pitfalls', cue: 'sec', quote, evidenceSeqs: [2, 3] } },
  ]
  let reflectionInputText = ''
  vi.spyOn(env.adapter, 'stream').mockImplementation(async function* (options) {
    if (options.purpose !== 'mindmem') {
      const toolCount = options.messages.filter(m => m.role === 'tool').length
      if (toolCount === 0) { yield* toolCallResponse('s1', 'run_shell', { cmd: 'show secret' }); return }
      if (toolCount === 1) { yield* toolCallResponse('s2', 'run_shell', { cmd: 'pnpm test:unit' }); return }
      yield* textResponse('Done cleanly: ' + quote + '.')
      return
    }
    const body = options.messages[0]!.content[0]!
    if (body.type === 'text' && body.text.includes('toolSteps')) {
      reflectionInputText = body.text
      const nextProposal = proposals.shift()
      yield* textResponse(JSON.stringify(nextProposal ?? { decision: 'skip' }))
      return
    }
    yield* textResponse('OK')
  })

  for (let i = 0; i < 4; i++) {
    await env.send('turn-' + i, 'Diagnose command run ' + i)
    await vi.waitFor(() => expect(proposals).toHaveLength(3 - i))
  }
  expect(callIndex).toBe(8)
  expect(reflectionInputText).not.toContain('sk-proj-secret1234567890')
  expect((await env.send('check', 'memory list')).mindmem.join('')).toContain('No verified')
})

it('AC-4: protects pinned/manual/user entries from execution overwrite, deduplicates store collisions, and evicts auto before manual', async () => {
  const quote1 = 'pass --frozen-lockfile in CI'
  const quote2 = 'second lesson on same slug'
  const quote3 = 'third lesson evicts auto before manual'
  const env = await createEnv([], { maxEntries: 3, consolidateEvery: 2, consolidationWindow: 4 })
  registerShellTool(env.ctx, () => 'CI ok')

  let mode: 'overwrite-user' | 'overwrite-pinned' | 'store-collision' | 'evict' = 'overwrite-user'
  let onReflectionDone: (() => void) | undefined
  vi.spyOn(env.adapter, 'stream').mockImplementation(async function* (options) {
    if (options.purpose === 'mindmem') {
      const msg = options.messages[0]!.content[0]!
      const text = msg.type === 'text' ? msg.text : ''
      if (text.includes('toolSteps')) {
        const steps = (JSON.parse(text) as { toolSteps: { seq: number }[] }).toolSteps
        const seqs = steps.slice(-2).map(s => s.seq)
        try {
          if (mode === 'overwrite-user') {
            yield* textResponse(JSON.stringify({
              decision: 'update',
              lesson: { key: 'lesson:core', slot: 'project.pitfalls', cue: 'ci', quote: quote1, evidenceSeqs: seqs },
            }))
            return
          }
          if (mode === 'overwrite-pinned') {
            yield* textResponse(JSON.stringify({
              decision: 'update',
              lesson: { key: 'lesson:pinned-core', slot: 'project.pitfalls', cue: 'ci pinned', quote: quote1, evidenceSeqs: seqs },
            }))
            return
          }
          if (mode === 'store-collision') {
            yield* textResponse(JSON.stringify({
              decision: 'store',
              lesson: { key: 'lesson:core', slot: 'project.pitfalls', cue: 'ci second', quote: quote2, evidenceSeqs: seqs },
            }))
            return
          }
          yield* textResponse(JSON.stringify({
            decision: 'store',
            lesson: { key: 'lesson:third', slot: 'project.pitfalls', cue: 'ci third', quote: quote3, evidenceSeqs: seqs },
          }))
          return
        } finally {
          onReflectionDone?.()
        }
      }
      yield* textResponse(JSON.stringify({ tau: 'No applicable memory', S: [], V: [] }))
      return
    }
    const toolCount = options.messages.filter(m => m.role === 'tool').length
    if (toolCount === 0) { yield* toolCallResponse('c1', 'run_shell', { cmd: 'pnpm test' }); return }
    const answer = mode === 'overwrite-user' || mode === 'overwrite-pinned' ? quote1 : mode === 'store-collision' ? quote2 : quote3
    yield* textResponse('Confirmed: ' + answer)
  })

  // Manual and pinned entries exist
  await env.send('manual', 'memory set lesson:core manual core lesson')
  await env.send('pinned-set', 'memory set lesson:pinned-core pinned core lesson')
  await env.send('pinned-pin', 'memory pin lesson:pinned-core')
  expect((await env.send('check0', 'memory list')).mindmem.join('')).toContain('manual core lesson')
  expect((await env.send('check0p', 'memory list')).mindmem.join('')).toContain('pinned core lesson')

  // Execution update targeting manual key must be refused
  const waitManualUpdate = new Promise<void>((resolve) => { onReflectionDone = resolve })
  await env.send('t1', 'Check CI run')
  await waitManualUpdate
  let listed = (await env.send('check1', 'memory list')).mindmem.join('')
  expect(listed).toContain('manual core lesson')
  expect(listed).not.toContain(quote1)

  // Execution update targeting pinned key must also be refused
  mode = 'overwrite-pinned'
  const waitPinnedUpdate = new Promise<void>((resolve) => { onReflectionDone = resolve })
  await env.send('t1p', 'Check CI pinned run')
  await waitPinnedUpdate
  listed = (await env.send('check1p', 'memory list')).mindmem.join('')
  expect(listed).toContain('pinned core lesson')
  expect(listed).not.toContain(quote1)

  // Execution store with colliding key gets deduplicated suffix instead of failing silently
  mode = 'store-collision'
  onReflectionDone = undefined
  await env.send('t2', 'Check CI run 2')
  await vi.waitFor(async () => {
    listed = (await env.send('check2-' + Math.random().toString(36).slice(2), 'memory list')).mindmem.join('')
    expect(listed).toContain('manual core lesson')
    expect(listed).toContain(quote2)
  })

  // Fourth entry under maxEntries: 3 evicts auto execution entry before pinned/manual core lessons
  mode = 'evict'
  await env.send('t3', 'Check CI run 3')
  await vi.waitFor(async () => {
    listed = (await env.send('check3-' + Math.random().toString(36).slice(2), 'memory list')).mindmem.join('')
    expect(listed).toContain('manual core lesson')
    expect(listed).toContain('pinned core lesson')
    expect(listed).toContain('"key":"lesson:third"')
  })
})

it('rechecks the referenced symlink on retarget, deletion and workspace escape', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lesson-links-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const root = join(dir, 'project')
  mkdirSync(root)
  writeFileSync(join(root, 'v1.txt'), 'v1')
  writeFileSync(join(root, 'v2.txt'), 'v2')
  writeFileSync(join(dir, 'outside.txt'), 'v1')
  const link = join(root, 'current.txt')
  symlinkSync('v1.txt', link)
  symlinkSync('v1.txt', join(root, 'other.txt'))
  const refs = await resolveSafeFileRefs(root, ['./current.txt', 'current.txt', 'other.txt', 'v1.txt'])
  expect(refs.map(ref => ref.path)).toEqual(['current.txt', 'other.txt', 'v1.txt'])
  expect(await detectStaleFiles(root, refs)).toEqual([])
  unlinkSync(link)
  symlinkSync('v2.txt', link)
  expect(await detectStaleFiles(root, refs)).toEqual(['current.txt'])
  unlinkSync(link)
  expect(await detectStaleFiles(root, refs)).toEqual(['current.txt'])
  symlinkSync('../outside.txt', link)
  expect(await detectStaleFiles(root, refs)).toEqual(['current.txt'])
  expect(await resolveSafeFileRefs(root, ['current.txt', '../outside.txt', join(root, 'v1.txt')])).toEqual([])
})

it('AC-5: tracks workspace fileRefs inside cwd, rejects escaping symlinks, and flags staleFiles on edit/delete', async () => {
  const quote = 'scripts/helper.mjs requires --strict'
  const outsideFile = mkdtempSync(join(tmpdir(), 'outside-'))
  onTestFinished(() => rmSync(outsideFile, { recursive: true, force: true }))
  writeFileSync(join(outsideFile, 'secret.txt'), 'outside')

  const env = await createEnv([])
  const scriptPath = join(env.dir, 'scripts/helper.mjs')
  mkdirSync(dirname(scriptPath), { recursive: true })
  writeFileSync(scriptPath, 'console.log("v1")\n')
  symlinkSync(join(outsideFile, 'secret.txt'), join(env.dir, 'escaped-link.txt'))
  registerShellTool(env.ctx, () => 'v1 ok')

  vi.spyOn(env.adapter, 'stream').mockImplementation(async function* (options) {
    if (options.purpose === 'mindmem') {
      const block = options.messages[0]!.content[0]!
      const text = block.type === 'text' ? block.text : ''
      if (text.includes('toolSteps')) {
        const steps = (JSON.parse(text) as { toolSteps: { seq: number }[] }).toolSteps
        yield* textResponse(JSON.stringify({
          decision: 'store',
          lesson: {
            key: 'lesson:helper-strict',
            slot: 'project.pitfalls',
            cue: 'helper strict flag',
            quote,
            evidenceSeqs: steps.map(s => s.seq),
            filePaths: ['scripts/helper.mjs', '../outside.txt', 'escaped-link.txt'],
          },
        }))
        return
      }
      yield* textResponse(JSON.stringify({ tau: 'Re-verify helper', S: ['lesson:helper-strict'], V: [] }))
      return
    }
    const toolCount = options.messages.filter(m => m.role === 'tool').length
    if (toolCount === 0) { yield* toolCallResponse('f1', 'run_shell', { cmd: 'node scripts/helper.mjs --strict' }); return }
    yield* textResponse('Verified: ' + quote + '.')
  })

  await env.send('t1', 'Verify scripts/helper.mjs')
  await vi.waitFor(async () => {
    const listed = (await env.send('l1-' + Math.random().toString(36).slice(2), 'memory list')).mindmem.join('')
    expect(listed).toContain(quote)
    expect(listed).not.toContain('staleFiles')
  })

  // Modify referenced file -> staleFiles reported in memory list, /memory show (interactive), and recall
  writeFileSync(scriptPath, 'console.log("v2 modified")\n')
  const listedEdited = (await env.send('l2', 'memory list')).mindmem.join('')
  expect(listedEdited).toContain('"staleFiles":["scripts/helper.mjs"]')
  expect(listedEdited).not.toContain('escaped-link.txt')

  const agent = await env.ctx.agentLoop.create(SessionId('show-interactive'), {}, { cwd: env.dir })
  const shown = await env.ctx.commands.execute(agent, '/memory show lesson:helper-strict', [], new AbortController().signal)
  expect(shown?.result.text).toContain('[execution, 文件版本未核验, stale: scripts/helper.mjs]')

  const recalled = (await env.send('q1', 'How should I run helper.mjs?')).mindmem.join('')
  expect(recalled).toContain('Re-verify records listing staleFiles')
  expect(recalled).toContain('"staleFiles":["scripts/helper.mjs"]')

  expect(recalled).toContain('"recheckCommand":"node scripts/helper.mjs --strict"')
  expect(recalled).not.toContain('"invalidatedCommand"')
  await vi.waitFor(async () => {
    const list = await env.send('updated-' + Math.random().toString(36).slice(2), 'memory list')
    expect(list.mindmem.join('')).toContain('"successCount":1')
  })

  // Deleting file still keeps staleFiles flagged
  unlinkSync(scriptPath)
  const listedDeleted = (await env.send('l3', 'memory list')).mindmem.join('')
  expect(listedDeleted).toContain('"staleFiles":["scripts/helper.mjs"]')
})

it('AC-6: drops tampered execution lessons during verify, consolidates lessons with sourceKind/staleFiles, and drains post-turn jobs on dispose', async () => {
  const quote1 = 'pass --port 48626 for embeddings'
  const quote2 = 'pass --timeout 5000 for embeddings'
  const env = await createEnv([], { consolidateEvery: 2, consolidationWindow: 4 })
  const embedScript = join(env.dir, 'scripts/embed.sh')
  mkdirSync(dirname(embedScript), { recursive: true })
  writeFileSync(embedScript, '#!/usr/bin/env bash\necho v1\n')
  registerShellTool(env.ctx, () => 'embeddings ready')

  let sawConsolidate = false
  let consolidatedRecords: { key: string; sourceKind?: string; staleFiles?: string[] }[] = []
  let round = 0
  vi.spyOn(env.adapter, 'stream').mockImplementation(async function* (options) {
    if (options.purpose === 'mindmem') {
      const block = options.messages[0]!.content[0]!
      const text = block.type === 'text' ? block.text : ''
      if (text.includes('toolSteps')) {
        const steps = (JSON.parse(text) as { toolSteps: { seq: number }[] }).toolSteps
        const current = ++round
        if (current === 1) {
          yield* textResponse(JSON.stringify({
            decision: 'store',
            lesson: {
              key: 'lesson:embed-port', slot: 'project.pitfalls', cue: 'embed port',
              quote: quote1, evidenceSeqs: steps.map(s => s.seq), filePaths: ['scripts/embed.sh'],
            },
          }))
          return
        }
        yield* textResponse(JSON.stringify({
          decision: 'store',
          lesson: {
            key: 'lesson:embed-timeout', slot: 'project.pitfalls', cue: 'embed timeout',
            quote: quote2, evidenceSeqs: steps.map(s => s.seq),
          },
        }))
        return
      }
      if (text.includes('"records"')) {
        sawConsolidate = true
        consolidatedRecords = (JSON.parse(text) as { records: typeof consolidatedRecords }).records
        yield* textResponse(JSON.stringify({
          updates: [{ key: 'lesson:embed-port', dimension: 'project.pitfalls', cue: 'Use port 48626 & timeout 5000 (verify scripts/embed.sh)', sources: ['lesson:embed-port', 'lesson:embed-timeout'] }],
        }))
        return
      }
      yield* textResponse(JSON.stringify({ tau: 'No applicable memory', S: [], V: [] }))
      return
    }
    const toolCount = options.messages.filter(m => m.role === 'tool').length
    if (toolCount === 0) { yield* toolCallResponse('e1', 'run_shell', { cmd: 'scripts/embed.sh --port 48626' }); return }
    const answer = round === 0 ? quote1 : quote2
    yield* textResponse('Confirmed: ' + answer + '.')
  })

  await env.send('e1', 'Check embeddings startup')
  await vi.waitFor(async () => {
    expect((await env.send('chk1-' + Math.random().toString(36).slice(2), 'memory list')).mindmem.join('')).toContain(quote1)
  })
  // Edit referenced file before the second lesson triggers consolidation
  writeFileSync(embedScript, '#!/usr/bin/env bash\necho v2\n')
  await env.send('e2', 'Check embeddings timeout')
  await vi.waitFor(() => expect(sawConsolidate).toBe(true))
  expect(consolidatedRecords).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: 'lesson:embed-port', sourceKind: 'execution', staleFiles: ['scripts/embed.sh'] }),
    expect.objectContaining({ key: 'lesson:embed-timeout', sourceKind: 'execution' }),
  ]))

  // Tamper with one referenced tool/result event in verify -> lesson must be rejected
  const readOrig = env.ctx.sessionQuery.readEvent.bind(env.ctx.sessionQuery)
  const spy = vi.spyOn(env.ctx.sessionQuery, 'readEvent').mockImplementation(async (req, signal) => {
    const res = await readOrig(req, signal)
    if (res.target.type === 'tool/result') {
      return {
        ...res,
        target: {
          ...res.target,
          data: {
            ...res.target.data,
            message: { ...res.target.data.message, content: [{ type: 'text' as const, text: 'tampered output' }] },
          },
        },
      }
    }
    return res
  })
  try {
    expect((await env.send('after-tamper', 'memory list')).mindmem.join('')).toContain('No verified')
  } finally {
    spy.mockRestore()
  }

  // In-flight post-turn reflection aborts/drains cleanly when ctx.fiber.dispose() runs
  const hangEnv = await createEnv([])
  registerShellTool(hangEnv.ctx, () => 'ok')
  const reflectionStarted = Promise.withResolvers<void>()
  vi.spyOn(hangEnv.adapter, 'stream').mockImplementation(async function* (options) {
    if (options.purpose === 'mindmem') {
      reflectionStarted.resolve()
      await new Promise((_resolve, reject) => {
        options.signal?.addEventListener('abort', () => reject(new Error('aborted on dispose')), { once: true })
      })
      return
    }
    const toolCount = options.messages.filter(m => m.role === 'tool').length
    if (toolCount === 0) { yield* toolCallResponse('h1', 'run_shell', { cmd: 'ok' }); return }
    yield* textResponse('Completed tool check.')
  })
  await hangEnv.send('hang-turn', 'Run tool check')
  await reflectionStarted.promise
  await expect(hangEnv.ctx.fiber.dispose()).resolves.toBeUndefined()
})

it('redacts JSON-escaped secrets in tool payloads and suppresses multi-steered refusals on step >= 2', async () => {
  // 1) JSON-formatted secrets inside tool arguments/results must NOT leak into reflection prompts
  const secretEnv = await createEnv([])
  let stepCall = 0
  registerShellTool(secretEnv.ctx, () => {
    stepCall++
    return stepCall === 1 ? '{"password":"mysecret123"}' : 'clean passing output'
  })
  const reflectionInputs: string[] = []
  const secretQuote = 'keep clean output verified'
  const reflected = Promise.withResolvers<void>()
  vi.spyOn(secretEnv.adapter, 'stream').mockImplementation(async function* (options) {
    if (options.purpose === 'mindmem') {
      const msg = options.messages[0]!.content[0]!
      const text = msg.type === 'text' ? msg.text : ''
      if (text.includes('toolSteps')) {
        reflectionInputs.push(text)
        const parsed = JSON.parse(text) as { toolSteps: { seq: number; isError: boolean }[] }
        const passSeqs = parsed.toolSteps.filter(s => !s.isError).map(s => s.seq)
        yield* textResponse(JSON.stringify({
          decision: 'store',
          lesson: { key: 'lesson:clean-check', slot: 'project.pitfalls', cue: 'clean check', quote: secretQuote, evidenceSeqs: passSeqs },
        }))
        reflected.resolve()
        return
      }
      yield* textResponse(JSON.stringify({ tau: 'No applicable memory', S: [], V: [] }))
      return
    }
    const toolCount = options.messages.filter(m => m.role === 'tool').length
    if (toolCount === 0) { yield* toolCallResponse('s1', 'run_shell', { payload: '{"api_key":"secret_val_123"}' }); return }
    if (toolCount === 1) { yield* toolCallResponse('s2', 'run_shell', { cmd: 'echo ok' }); return }
    yield* textResponse('Done: ' + secretQuote)
  })
  await secretEnv.send('sec-turn', 'Run checks without leaking secrets')
  await reflected.promise
  expect(reflectionInputs).toHaveLength(1)
  expect(reflectionInputs[0]).not.toContain('secret_val_123')
  expect(reflectionInputs[0]).not.toContain('mysecret123')
  expect(reflectionInputs[0]).toContain('clean passing output')

  // 2) Steered refusal on step >= 2 followed by a benign steered message must still suppress reflection
  const steerEnv = await createEnv(['Saved'])
  await steerEnv.send('seed', 'memory set guide hidden-in-this-turn')
  let lookups = 0
  const toolStarted = Promise.withResolvers<void>()
  const releaseTool = Promise.withResolvers<void>()
  registerShellTool(steerEnv.ctx, async () => {
    toolStarted.resolve()
    await releaseTool.promise
    return 'steered ok'
  })
  vi.spyOn(steerEnv.adapter, 'stream').mockImplementation(async function* (options) {
    if (options.purpose === 'mindmem') {
      lookups++
      yield* textResponse(JSON.stringify({ tau: 'relevant', S: ['guide'], V: [] }))
      return
    }
    const toolCount = options.messages.filter(m => m.role === 'tool').length
    if (toolCount === 0) { yield* toolCallResponse('st1', 'run_shell', { cmd: 'run' }); return }
    yield* textResponse('Completed steered turn.')
  })
  const handle = await steerEnv.ctx.agents.create({
    sessionId: SessionId('steer-multi'), agentOptions: { provider: 'mock', model: 'mock' }, meta: { cwd: steerEnv.dir },
  })
  handle.agent.followup(createUserMessage({ content: [{ type: 'text', text: 'Run check without using memory' }], source: { kind: 'user' } }))
  await toolStarted.promise
  handle.agent.steer(createUserMessage({ content: [{ type: 'text', text: 'Do it without using memory' }], source: { kind: 'user' } }))
  handle.agent.steer(createUserMessage({ content: [{ type: 'text', text: '继续运行即可' }], source: { kind: 'user' } }))
  releaseTool.resolve()
  await handle.agent.whenIdle()
  await memory.whenPublished(handle.agent.session)
  expect(lookups).toBe(0)
  expect(JSON.stringify(handle.agent.session.snapshotEvents())).not.toContain('hidden-in-this-turn')
  await steerEnv.send('next', 'Run check')
  expect(lookups).toBeGreaterThan(0)
})

it.each([
  { image: false, refusal: '请不要记住这件事' },
  { image: true, refusal: '请不要记住这件事' },
  { image: false, refusal: 'Remember: cancel that request. Run yarn build.' },
  { image: true, refusal: '记住：撤回刚才的请求。用 yarn 构建。' },
])('cancels a staged automatic write on later refusal $refusal with image = $image', async ({ image, refusal }) => {
  const quote = '本项目默认用 pnpm'
  const env = await createEnv([
    JSON.stringify({ decision: 'store', remember: { key: 'pkg', kind: 'project', cue: 'package manager', quote } }),
    toolCallResponse('call', 'run_shell', { cmd: 'check' }), 'OK', 'OK',
  ], { autoExtract: true })
  const started = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  registerShellTool(env.ctx, async () => { started.resolve(); await release.promise; return 'ok' })
  const task = env.ctx.agents.create({
    sessionId: SessionId('stage'), agentOptions: { provider: 'mock', model: 'mock' }, meta: { cwd: env.dir },
  })
  const { agent } = await task
  agent.followup(createUserMessage({ content: [{ type: 'text', text: quote + '，请运行检查。' }], source: { kind: 'user' } }))
  await started.promise
  const ref: import('@deepseek-ai/dsh-llm').ImageBlock = {
    type: 'image', attachment: { attachmentId: 'a'.repeat(64) as typeof ref.attachment.attachmentId,
      mediaType: 'image/png', bytes: 128, width: 1, height: 1 },
  }
  agent.steer(createUserMessage({ content: [{ type: 'text', text: refusal }, ...(image ? [ref] : [])],
    source: { kind: 'user' } }))
  release.resolve()
  await agent.whenIdle()
  expect((await env.send('audit', 'memory list')).mindmem.join('')).toContain('No verified')
})

it.each(['[exit code: 1]', '[timed out after 200ms]', '[killed by signal: SIGTERM]', '[stopped: cancelled]'])(
  'does not convert a rendered failure into a pass even after a long log %s', async marker => {
    const env = await createEnv([toolCallResponse('c', 'run_shell', { cmd: 'test' }), 'Done.', '{"decision":"skip"}'])
    registerShellTool(env.ctx, () => 'x'.repeat(800) + '\n' + marker)
    await env.send('fail', 'Run tests')
    await env.ctx.fiber.dispose()
    expect(env.adapter.requests.filter(r => r.purpose === 'mindmem')).toHaveLength(0)
  })

it('binds lessons to the file at execution and refuses implicit reflection writes', async () => {
  for (const decision of [undefined, 'store']) {
    const env = await createEnv([])
    const file = join(env.dir, 'test.mjs')
    writeFileSync(file, 'v1')
    registerShellTool(env.ctx, () => 'ok')
    const quote = 'node test.mjs --strict'
    const reflected = Promise.withResolvers<void>()
    vi.spyOn(env.adapter, 'stream').mockImplementation(async function* (o) {
      if (o.purpose === 'mindmem') {
        const frame = JSON.parse((o.messages[0]!.content[0] as {text: string}).text)
        writeFileSync(file, 'v2')
        yield* textResponse(JSON.stringify({ decision, lesson: { key: 'lesson:check', cue: 'check', quote,
          filePaths: ['test.mjs'], evidenceSeqs: [frame.toolSteps.at(-1).seq] } }))
        reflected.resolve()
      } else if (o.messages.some(m => m.role === 'tool') || JSON.stringify(o.messages).includes('memory list')) {
        yield* textResponse(quote)
      } else yield* toolCallResponse('test', 'run_shell', { cmd: quote })
    })
    const { agent } = await env.send('work', 'Run checks')
    await reflected.promise
    await memory.whenPublished(agent.session)
    const result = (await env.send('audit', 'memory list')).mindmem.join('')
    expect(result).toContain(decision ? '"staleFiles":["test.mjs"]' : 'No verified')
  }
})

it('credits only recalled commands actually replayed and flags a failed reuse', async () => {
  const env = await createEnv([])
  const selecting = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  let cmd = 'check --strict'
  let result = 'ok'
  const quote = 'check --strict'
  registerShellTool(env.ctx, () => result)
  let learned = false
  let conflicts = 0
  vi.spyOn(env.adapter, 'stream').mockImplementation(async function* (o) {
    if (o.purpose === 'mindmem') {
      const frame = JSON.parse((o.messages[0]!.content[0] as {text: string}).text)
      if (frame.toolSteps) {
        yield* textResponse(JSON.stringify(learned ? { decision: 'skip' } : { decision: 'store',
          lesson: { key: 'lesson:check', cue: 'check', quote, evidenceSeqs: [frame.toolSteps.at(-1).seq] } }))
        learned = true
      } else {
        if (frame.task === 'Review previous checks' && conflicts++ === 0) {
          return yield* textResponse(JSON.stringify({ tau: 'No applicable memory', S: ['lesson:check'], V: [] }))
        }
        if (frame.task === 'Forget before reconsidering') {
          if (conflicts++ === 4) {
            const editor = await env.ctx.agentLoop.create(SessionId('editor'), {}, { cwd: env.dir })
            await env.ctx.commands.execute(editor, '/memory forget lesson:check', [], new AbortController().signal)
          }
          return yield* textResponse(JSON.stringify({ tau: 'No applicable memory', S: ['lesson:check'], V: [] }))
        }
        if (frame.task === 'Contradict twice') {
          conflicts++
          return yield* textResponse(JSON.stringify({ tau: 'No applicable memory', S: ['lesson:check'], V: [] }))
        }
        if (frame.task === 'Wait for concurrent checks') {
          selecting.resolve()
          await resume.promise
        }
        yield* textResponse(JSON.stringify({ tau: 'verify', S: ['lesson:check'], V: [] }))
      }
    } else if (o.messages.some(m => m.role === 'tool') || JSON.stringify(o.messages).includes('memory list')) {
      yield* textResponse(quote)
    } else yield* toolCallResponse('test', 'run_shell', { cmd })
  })
  let n = 0
  const listed = async () => (await env.send('audit-' + n++, 'memory list')).mindmem.join('')
  await env.send('learn', 'Run checks')
  await vi.waitFor(async () => expect(await listed()).toContain(quote))
  cmd = 'other'
  const recovered = await env.send('recover', 'Review previous checks')
  expect(recovered.mindmem.join('')).toContain(quote)
  expect(conflicts).toBe(2)
  const rejected = await env.send('reject', 'Contradict twice')
  expect(rejected.mindmem).toEqual([])
  expect(conflicts).toBe(4)
  await env.send('unrelated', 'Run checks')
  expect(await listed()).not.toContain('successCount')
  cmd = quote
  await env.send('pass', 'Run checks')
  await vi.waitFor(async () => expect(await listed()).toContain('"successCount":1'))
  const waiting = env.send('waiting', 'Wait for concurrent checks')
  await selecting.promise
  result = 'failure\n[exit code: 1]'
  await env.send('fail', 'Run checks')
  await vi.waitFor(async () => expect(await listed()).toContain('"failureCount":1'))
  expect(await listed()).toContain('"needsReview":true')
  cmd = 'different'
  resume.resolve()
  const concurrent = (await waiting).mindmem.join('')
  expect(concurrent).toContain('"invalidatedCommand":"check --strict"')
  expect(concurrent).not.toContain('Tentative context')
  cmd = quote
  result = 'ok'
  const retry = await env.send('retry', 'Run checks')
  expect(retry.mindmem.join('')).toContain('"invalidatedCommand":"check --strict"')
  await memory.whenPublished(retry.agent.session)
  expect(await listed()).toContain('"needsReview":false')
  const forgotten = await env.send('forget', 'Forget before reconsidering')
  expect(forgotten.mindmem).toEqual([])
  expect(await listed()).not.toContain(quote)
  expect(conflicts).toBe(5)
})

it('does not mark a build command as failed when only its separate prerequisite was retried', async () => {
  const env = await createEnv([])
  const quote = 'node check.mjs then node build.mjs'
  let learning = true
  registerShellTool(env.ctx, () => learning ? 'ok' : '[exit code: 1]')
  vi.spyOn(env.adapter, 'stream').mockImplementation(async function* (o) {
    if (o.purpose === 'mindmem') {
      const frame = JSON.parse((o.messages[0]!.content[0] as { text: string }).text)
      if (!frame.toolSteps) return yield* textResponse(JSON.stringify({ tau: 'verify', S: ['lesson:build'], V: [] }))
      return yield* textResponse(JSON.stringify({ decision: 'store', lesson: {
        key: 'lesson:build', quote, cue: 'build', evidenceSeqs: [frame.toolSteps[1].seq, frame.toolSteps[3].seq],
      } }))
    }
    const count = o.messages.filter(message => message.role === 'tool').length
    if (!count && !JSON.stringify(o.messages).includes('memory list')) {
      return yield* toolCallResponse('c1', 'run_shell', { cmd: 'node check.mjs' })
    }
    if (learning && count === 1) return yield* toolCallResponse('c2', 'run_shell', { cmd: 'node build.mjs' })
    yield* textResponse(quote)
  })
  await memory.whenPublished((await env.send('learn', 'Verify build')).agent.session)
  learning = false
  const retry = await env.send('check', 'Recheck the build prerequisites')
  expect(retry.mindmem.join('')).toContain(quote)
  await memory.whenPublished(retry.agent.session)
  const audit = (await env.send('audit', 'memory list')).mindmem.join('')
  expect(audit).toContain(quote)
  expect(audit).not.toContain('"invalidatedCommand"')
  expect(audit).not.toContain('"failureCount"')
})

it('imports only execution evidence on an explicit one-way link and revokes it on source changes', async () => {
  const root = mkdtempSync(join(tmpdir(), 'mindmem-linked-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const from = join(root, 'source')
  const to = join(root, 'target')
  for (const dir of [from, to]) mkdirSync(dir)
  const config = { lessonLinks: [{ from, to }], ...baseConfig }
  const env = await createEnv([], config)
  const quote = 'The shared build uses node build.mjs'
  writeFileSync(join(from, 'build.mjs'), 'v1')
  registerShellTool(env.ctx, () => 'ok')
  let learning = false
  const candidates: string[] = []
  vi.spyOn(env.adapter, 'stream').mockImplementation(async function* (o) {
    if (o.purpose === 'mindmem') {
      const body = (o.messages[0]!.content[0] as { text: string }).text
      const frame = JSON.parse(body)
      if (frame.toolSteps) return yield* textResponse(JSON.stringify({ decision: 'store', lesson: {
        key: 'lesson:build', quote, cue: 'build', evidenceSeqs: [frame.toolSteps.at(-1).seq],
      } }))
      if (frame.task === 'Run the shared build') candidates.push(body)
      return yield* textResponse(JSON.stringify({ tau: 'verify', S: [], V: frame.candidates.filter(
        (c: { relatedProject?: boolean }) => c.relatedProject).map((c: { id: string }) => c.id) }))
    }
    if (learning && !o.messages.some(m => m.role === 'tool')) return yield* toolCallResponse('a', 'run_shell', { cmd: 'node build.mjs' })
    yield* textResponse(learning ? quote : 'ok')
  })
  await env.send('secret', 'memory set internal private-project-note', from)
  learning = true
  await memory.whenPublished((await env.send('train', 'Check the build', from)).agent.session)
  learning = false
  const ask = async (id: string, cwd = to) => (await env.send(id, 'Run the shared build', cwd)).mindmem.join('')
  expect(await ask('unrelated', env.dir)).toBe('')
  expect((await env.send('local', 'memory list', to)).mindmem.join('')).not.toContain(quote)
  const imported = await ask('related')
  expect(imported).toContain(quote)
  expect(imported).toContain('"relatedProject":true')
  expect(imported).not.toContain('"verifiedCommand"')
  expect(imported).not.toContain('"session":"train"')
  expect(candidates.join('')).not.toContain('private-project-note')
  expect(candidates.join('')).not.toContain(from)
  writeFileSync(join(from, 'build.mjs'), 'v2')
  expect(await ask('stale')).toBe('')
  writeFileSync(join(from, 'build.mjs'), 'v1')
  const read = env.ctx.sessionQuery.readEvent.bind(env.ctx.sessionQuery)
  const before = candidates.length
  let revoked = false
  vi.spyOn(env.ctx.sessionQuery, 'readEvent').mockImplementation(async (req, signal) => {
    const result = await read(req, signal)
    if (!revoked && candidates.length > before && result.target.type === 'tool/result') {
      revoked = true
      await env.send('forget', 'memory forget lesson:build', from)
    }
    return result
  })
  expect(await ask('in-flight')).toBe('')
  expect(revoked).toBe(true)
  expect(await ask('deleted')).toBe('')
})

it.each([true, false])('repairs a failed replay unless a concurrent revalidation won = %s', async concurrent => {
  const blocked = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  const env = await createEnv([])
  const a = 'node build.mjs --old'
  const b = 'node build.mjs --new'
  let changed = false
  let repairInput = ''
  registerShellTool(env.ctx, cmd => changed && cmd === a ? '[exit code: 2]' : 'passed')
  vi.spyOn(env.adapter, 'stream').mockImplementation(async function* (o) {
    if (o.purpose === 'mindmem') {
      const frame = JSON.parse((o.messages[0]!.content[0] as {text: string}).text)
      if (!frame.toolSteps) return yield* textResponse(JSON.stringify({ tau: 'build', S: ['lesson:build'], V: [] }))
      if (changed) {
        repairInput = JSON.stringify(frame.existingLessons)
        if (concurrent) { blocked.resolve(); await resume.promise }
        return yield* textResponse(JSON.stringify({ decision: 'update',
          lesson: { key: 'lesson:build', cue: 'build', quote: b, evidenceSeqs: [frame.toolSteps.at(-1).seq] } }))
      }
      if (repairInput) return yield* textResponse('{"decision":"skip"}')
      return yield* textResponse(JSON.stringify({ decision: 'store',
        lesson: { key: 'lesson:build', cue: 'build', quote: a,
          evidenceSeqs: [frame.toolSteps.at(-1).seq] } }))
    }
    if (JSON.stringify(o.messages).includes('memory list')) return yield* textResponse('ok')
    const n = o.messages.filter(m => m.role === 'tool').length
    if (!n) return yield* toolCallResponse('a', 'run_shell', { cmd: a })
    if (changed && n === 1) return yield* toolCallResponse('b', 'run_shell', { cmd: b })
    yield* textResponse(changed ? b : a)
  })
  await memory.whenPublished((await env.send('learn', 'Build')).agent.session)
  changed = true
  const repair = (await env.send('repair', 'Build again')).agent.session
  if (concurrent) {
    await blocked.promise
    changed = false
    await memory.whenPublished((await env.send('recheck', 'Build again')).agent.session)
    resume.resolve()
  }
  await memory.whenPublished(repair)
  const list = (await env.send('audit', 'memory list')).mindmem.join('')
  expect(repairInput).toContain('"needsReview":true')
  expect(repairInput).toContain(a)
  if (concurrent) {
    expect(list).toContain('"needsReview":false')
    expect(list).toContain('"verifiedCommand":"' + a + '"')
    expect(list).not.toContain(b)
    return
  }
  expect(list).toContain('"failedCommand":"' + a + '"')
  expect(list).toContain('"verifiedCommand":"' + b + '"')
  expect(list.split('\n')).toHaveLength(2)
})

it('keeps independent successful methods when a proposed correction has no evidence that the old method failed', async () => {
  const env = await createEnv([])
  registerShellTool(env.ctx, () => 'passed')
  let cmd = 'build --docs'
  vi.spyOn(env.adapter, 'stream').mockImplementation(async function* (o) {
    if (o.purpose === 'mindmem') {
      const frame = JSON.parse((o.messages[0]!.content[0] as {text: string}).text)
      if (!frame.toolSteps) return yield* textResponse(JSON.stringify({ tau: 'build', S: ['lesson:build'], V: [] }))
      return yield* textResponse(JSON.stringify({ decision: cmd.endsWith('docs') ? 'store' : 'update',
        lesson: { key: 'lesson:build', cue: cmd, quote: cmd, evidenceSeqs: [frame.toolSteps.at(-1).seq] } }))
    }
    if (!o.messages.some(m => m.role === 'tool') && !JSON.stringify(o.messages).includes('memory list')) {
      return yield* toolCallResponse('run', 'run_shell', { cmd })
    }
    yield* textResponse(cmd)
  })
  await memory.whenPublished((await env.send('docs', 'Compile documentation')).agent.session)
  cmd = 'build --api'
  await memory.whenPublished((await env.send('api', 'Build the API')).agent.session)
  const list = (await env.send('audit', 'memory list')).mindmem.join('')
  expect(list).toContain('build --docs')
  expect(list).toContain('build --api')
})

it('gives the main model a small opt-in set of verified methods without forwarding ordinary notes', async () => {
  const config = { ...baseConfig, directLessonLimit: 3 }
  const env = await createEnv([], config)
  const quote = 'Run npm test -- --serial for this checkout'
  registerShellTool(env.ctx, () => 'passed')
  let learn = false
  let malformed = false
  let selected = ''
  vi.spyOn(env.adapter, 'stream').mockImplementation(async function* (o) {
    if (o.purpose === 'mindmem') {
      const text = (o.messages[0]!.content[0] as { text: string }).text
      const frame = JSON.parse(text)
      if (frame.toolSteps) return yield* textResponse(JSON.stringify({ decision: 'store',
        lesson: { key: 'lesson:serial', cue: 'serial', quote, evidenceSeqs: [frame.toolSteps.at(-1).seq] } }))
      selected = text
      if (malformed) return yield* textResponse('broken json')
      return yield* textResponse(JSON.stringify({ tau: 'No applicable memory', S: [], V: [] }))
    }
    if (learn && !o.messages.some(m => m.role === 'tool')) return yield* toolCallResponse('a', 'run_shell', { cmd: 'npm test -- --serial' })
    yield* textResponse(learn ? quote : 'OK')
  })
  learn = true
  await memory.whenPublished((await env.send('train', 'Check this')).agent.session)
  learn = false
  expect((await env.send('direct', 'Run tests')).mindmem.join('')).toContain(quote)
  expect(selected).toBe('')
  await env.send('local', 'memory set note user-local-rule')
  const result = (await env.send('use', 'Run tests')).mindmem.join('')
  expect(result).toContain(quote)
  expect(result).not.toContain('user-local-rule')
  expect(selected).toContain('user-local-rule')
  expect(selected).not.toContain(quote)
  malformed = true
  selected = ''
  const fallback = (await env.send('malformed', 'Run tests')).mindmem.join('')
  expect(selected).toContain('user-local-rule')
  expect(fallback).toContain(quote)
  expect(fallback).not.toContain('user-local-rule')
  expect((await env.send('ack', 'Remember: use npm. Just reply OK.')).mindmem.join('')).not.toContain(quote)
  expect((await env.send('decline', 'Do it without using memory')).mindmem.join('')).toBe('')
})

it('does not invalidate stable inputs when the tool rewrites its own report', async () => {
  const env = await createEnv([])
  const cmd = 'runner -c build.ini --result=report.xml'
  const input = join(env.dir, 'build.ini')
  const output = join(env.dir, 'report.xml')
  writeFileSync(input, 'initial')
  writeFileSync(output, 'old')
  registerShellTool(env.ctx, () => { writeFileSync(output, 'new result'); return 'passed' })
  vi.spyOn(env.adapter, 'stream').mockImplementation(async function* (o) {
    if (o.purpose === 'mindmem') {
      const frame = JSON.parse((o.messages[0]!.content[0] as { text: string }).text)
      return yield* textResponse(JSON.stringify({ decision: 'store', lesson: { key: 'lesson:run',
        cue: 'runner', quote: cmd, evidenceSeqs: [frame.toolSteps.at(-1).seq] } }))
    }
    if (!o.messages.some(m => m.role === 'tool') && !JSON.stringify(o.messages).includes('memory list')) {
      return yield* toolCallResponse('tool', 'run_shell', { cmd })
    }
    yield* textResponse(cmd)
  })
  await memory.whenPublished((await env.send('train', 'Check build')).agent.session)
  writeFileSync(output, 'another result')
  const listing = (await env.send('check', 'memory list')).mindmem.join('')
  expect(listing).toContain(cmd)
  expect(listing).not.toContain('staleFiles')
  writeFileSync(input, 'changed')
  expect((await env.send('changed', 'memory list')).mindmem.join('')).toContain('"staleFiles":["build.ini"]')
})

it.each([
  { lessonLinks: [{ from: 'relative', to: '/work' }] },
  { lessonLinks: [{ from: '/work', to: '/work' }] },
  { lessonLinks: [{ from: '/work', to: '/target' }], postTurnLessons: false },
  { directLessonLimit: 1, postTurnLessons: false },
  { directLessonLimit: 17 },
  { preflightLessons: true, postTurnLessons: false },
])('rejects inconsistent lesson sharing configuration %o', async config => {
  await expect(createEnv([], config)).rejects.toThrow(/lessonLinks|directLessonLimit|preflightLessons/)
})

it('rejects an ordinary automatic update to an execution recipe', async () => {
  const env = await createEnv([])
  registerShellTool(env.ctx, () => 'passed')
  let learn = true
  const quote = 'Always use make docs'
  vi.spyOn(env.adapter, 'stream').mockImplementation(async function* (o) {
    if (o.purpose === 'mindmem') {
      const frame = JSON.parse((o.messages[0]!.content[0] as { text: string }).text)
      if (frame.toolSteps) return yield* textResponse(JSON.stringify({ decision: 'store',
        lesson: { key: 'lesson:build', cue: 'build', quote: 'make test', evidenceSeqs: [frame.toolSteps.at(-1).seq] } }))
      return yield* textResponse(JSON.stringify({ decision: 'update', tau: 'correct', S: [], V: [],
        remember: { key: 'lesson:build', kind: 'lesson', cue: 'build', quote } }))
    }
    if (learn && !o.messages.some(m => m.role === 'tool')) return yield* toolCallResponse('a', 'run_shell', { cmd: 'make test' })
    yield* textResponse('make test')
  })
  const { agent } = await env.send('train', 'Build')
  await memory.whenPublished(agent.session)
  learn = false
  const update = await env.send('replace', quote)
  await memory.whenPublished(update.agent.session)
  expect(update.mindmem.join('')).not.toContain('scheduled')
  expect((await env.send('audit', 'memory list')).mindmem.join('')).toContain('"verifiedCommand":"make test"')
})

it('drops a snapshot changed between the tool result and asynchronous hashing', async () => {
  const env = await createEnv([toolCallResponse('a', 'run_shell', { cmd: 'make test.ini' }), 'ok'], { postTurnLessons: false })
  registerShellTool(env.ctx, () => 'passed')
  const { events } = await env.send('test', 'Build')
  const call = events.find(e => e.type === 'tool/call')!
  const result = events.find(e => e.type === 'tool/result')!
  const trace: TurnTrace = { cwd: env.dir, userPrompt: 'test', route: { provider: 'mock', model: 'mock' },
    turn: call.data.turn, tools: [], suppressed: false }
  writeFileSync(join(env.dir, 'test.ini'), 'original')
  observeToolEvent(trace, call)
  observeToolEvent(trace, result)
  writeFileSync(join(env.dir, 'test.ini'), 'changed')
  expect(await trace.tools[0]!.files).toBeUndefined()
})

it('checks the current task against cited conditions before reusing a verified method', async () => {
  const env = await createEnv([], { preflightLessons: true, directLessonLimit: 4, simpleMaxTokens: 128 })
  const input = join(env.dir, 'build.ini')
  writeFileSync(input, 'old')
  const command = 'builder -c build.ini'
  const quote = 'For preview builds use ' + command
  const task = 'Make a preview build with current settings'
  let train = true
  let answer: unknown = { matches: [{ id: 0, mode: 'reuse', condition: 'preview builds', current: 'preview build' }] }
  let change = false
  let revoke = false
  const checks: string[] = []
  const budgets: (number | undefined)[] = []
  registerShellTool(env.ctx, () => 'passed')
  vi.spyOn(env.adapter, 'stream').mockImplementation(async function* (o) {
    if (o.purpose === 'mindmem') {
      const body = (o.messages[0]!.content[0] as { text: string }).text
      const frame = JSON.parse(body)
      if (frame.toolSteps) return yield* textResponse(JSON.stringify({ decision: 'store',
        lesson: { key: 'lesson:build', cue: 'preview', quote, evidenceSeqs: [frame.toolSteps.at(-1).seq] } }))
      if (frame.preflight) {
        checks.push(body)
        budgets.push(o.maxTokens)
        if (change) writeFileSync(input, 'new')
        return yield* textResponse(JSON.stringify(answer))
      }
      if (revoke) {
        revoke = false
        await env.send('remove', 'memory forget lesson:build')
      }
      return yield* textResponse('{"tau":"No applicable memory","S":[],"V":[]}')
    }
    if (train && !o.messages.some(m => m.role === 'tool')) return yield* toolCallResponse('b', 'run_shell', { cmd: command })
    yield* textResponse(train ? quote : 'ok')
  })
  await memory.whenPublished((await env.send('learn', 'Run a preview')).agent.session)
  train = false
  const ask = async (id: string) => (await env.send(id, task)).mindmem.join('')
  expect(await ask('same')).toContain('"mode":"reuse"')
  expect(checks[0]).toContain(quote)
  expect(budgets).toEqual([128])
  change = true
  const changed = await ask('race')
  expect(changed).toContain('"mode":"adapt"')
  expect(changed).not.toContain('"verifiedCommand"')
  change = false
  expect(await ask('changed')).toContain('"recheckCommand"')
  expect(checks.at(-1)).toContain('build.ini')
  expect(checks.at(-1)).not.toContain('"new"')
  answer = { matches: [{ id: 0, mode: 'reuse', condition: 'preview builds', current: 'made up' }] }
  expect(await ask('fabricated')).toBe('')
  answer = { matches: [] }
  expect(await ask('wrong-job')).toBe('')
  expect((await env.send('refusal', 'Do it without using memory')).mindmem).toEqual([])
  expect(checks).toHaveLength(5)
  expect((await env.send('list', 'memory list')).mindmem.join('')).toContain(command)
  await env.send('note', 'memory set info preview')
  revoke = true
  const revoked = await env.send('concurrent', task)
  expect(revoke).toBe(false)
  expect(checks).toHaveLength(5)
  expect(JSON.stringify(revoked.events)).not.toContain(command)
  expect(revoked.mindmem).toEqual([])
})

async function patchEnv(config: Partial<memory.Config> = {}) {
  const env = await createEnv([], {
    verifiedPatchTools: ['test_edit'], preflightLessons: true, directLessonLimit: 1, ...config,
  })
  const state = {
    onTest: async () => {},
    file: 'parser.py', replacement: '    return value.strip()', execute: true,
    receipt: '{"verified":true}', reply: 'Done.',
  }
  writeFileSync(join(env.dir, state.file), 'def clean(value):\n    return value')
  env.ctx.tools.register({
    name: 'test_edit', description: 'Test one edit in a clean copy',
    parameters: { type: 'object', properties: { file: { type: 'string' }, patch: {} } },
    output: { schema: { type: 'string' }, render: (_, value) => [{ type: 'text', text: String(value) }] },
    execute: async () => { await state.onTest(); return state.receipt },
  })
  vi.spyOn(env.adapter, 'stream').mockImplementation(async function* (o) {
    if (o.purpose === 'mindmem') return yield* textResponse('{"decision":"skip"}')
    if (state.execute && !o.messages.some(m => m.role === 'tool')) {
      yield* toolCallResponse('edit', 'test_edit', {
        file: state.file, patch: { first: 2, last: 2, replacement: state.replacement },
      })
    } else yield* textResponse(state.reply)
  })
  const submit = async (id: string, text: string) => {
    const result = await env.send(id, text)
    await memory.whenPublished(result.agent.session)
    return result.mindmem.join('')
  }
  return { ...env, state, submit }
}

it('keeps distinct verified patches behind identical replies and ranks the exact task before newer edits', async () => {
  const { dir, state, submit } = await patchEnv()
  const task = 'Trim the string in parser.py'
  const initial = state.replacement
  await submit('first', task)
  state.replacement = '    return value.lower()'
  await submit('other', 'Fold case in parser.py')
  state.execute = false
  const repeat = await submit('repeat', task)
  expect(repeat).toContain('"historicalPatch"')
  expect(repeat).toContain(initial)
  expect(repeat).not.toContain(state.replacement)
  expect(repeat).not.toContain('"staleFiles":')
  writeFileSync(join(dir, state.file), 'changed')
  expect(await submit('backport', task)).toContain('"staleFiles":["parser.py"]')
  expect(await submit('optout', 'Do it without using memory')).toBe('')
  const key = JSON.parse(repeat.split('\n')[1]!).key
  await submit('forget', 'memory forget ' + key)
  expect(await submit('next', task)).not.toContain(initial)
})

it('does not promote failed, unconfirmed, private or untrusted edits', async () => {
  for (const kind of ['unlisted', 'failed', 'noReceipt', 'missing', 'optout', 'secret']) {
    const { state, submit } = await patchEnv(kind === 'unlisted' ? { verifiedPatchTools: [] } : {})
    if (kind === 'failed') state.receipt = '[exit code: 1]'
    if (kind === 'noReceipt') state.receipt = 'passed'
    if (kind === 'missing') state.file = 'unknown.py'
    if (kind === 'secret') state.replacement = 'password = "example-password-12345"'
    await submit('fix', kind === 'optout' ? 'Do it without using memory' : 'Normalize parser.py')
    state.execute = false
    expect(await submit('list', 'memory list'), kind).not.toContain('lesson:patch-')
  }
})

it('withholds a patch after failed replay until it passes verification again', async () => {
  const { state, submit } = await patchEnv()
  const task = 'Trim in parser.py'
  await submit('fix', task)
  state.receipt = '[exit code: 1]'
  expect(await submit('fail', task)).toContain(state.replacement)
  state.execute = false
  expect(await submit('later', task)).not.toContain(state.replacement)
  expect(await submit('inspect', 'memory list')).toContain('"failureCount":1')
  state.execute = true
  state.receipt = '{"verified":true}'
  await submit('retest', task)
  state.execute = false
  expect(await submit('recovered', task)).toContain(state.replacement)
})

it('requires an explicit direct lesson budget for verified patch tools', async () => {
  await expect(createEnv([], { verifiedPatchTools: ['test_edit'] })).rejects.toThrow('directLessonLimit')
})

it.each([true, false])('keeps checker evidence local and rechecks both source events (failure=%s)', async rejected => {
  const from = mkdtempSync(join(tmpdir(), 'patch-source-'))
  const to = mkdtempSync(join(tmpdir(), 'patch-target-'))
  onTestFinished(() => {
    for (const dir of [from, to]) rmSync(dir, { recursive: true, force: true })
  })
  const { state, send, ctx } = await patchEnv({ lessonLinks: [{ from, to }], learnPatchFailures: rejected })
  if (rejected) state.receipt = memory.patchRejection('regression')
  const task = 'Trim in parser.py'
  for (const dir of [from, to]) writeFileSync(join(dir, state.file), 'def clean(value):\n    return value')
  await memory.whenPublished((await send('fix', task, from)).agent.session)
  state.execute = false
  expect((await send('same', task, from)).mindmem.join('')).toContain(state.replacement)
  expect((await send('other', task, to)).mindmem.join('')).toBe('')
  const read = ctx.sessionQuery.readEvent.bind(ctx.sessionQuery)
  let missing = 'tool/call'
  vi.spyOn(ctx.sessionQuery, 'readEvent').mockImplementation(async (req, signal) => {
    const result = await read(req, signal)
    if (result.target.type === missing) throw new Error('source unavailable')
    return result
  })
  expect((await send('call', task, from)).mindmem.join('')).toBe('')
  missing = 'tool/result'
  expect((await send('result', task, from)).mindmem.join('')).toBe('')
})

it.each(['recall', 'list', 'show', 'search'])('limits whole patches and rechecks forget during %s', async action => {
  const { state, submit, ctx } = await patchEnv({ maxContextBytes: 2400 })
  const task = 'Clean parser.py'
  state.replacement = 'x'.repeat(1800)
  await submit('large', task)
  state.execute = false
  expect(await submit('small', task)).toBe('')
  const key = JSON.parse((await submit('list', 'memory list')).split('\n')[1]!).key
  await submit('forget', 'memory forget ' + key)
  state.execute = true
  state.replacement = '    return value.upper()'
  await submit('ordinary', task)
  state.execute = false
  const next = JSON.parse((await submit('next', task)).split('\n')[1]!).key
  const read = ctx.sessionQuery.readEvent.bind(ctx.sessionQuery)
  let revoked = false
  vi.spyOn(ctx.sessionQuery, 'readEvent').mockImplementation(async (req, signal) => {
    const result = await read(req, signal)
    if (result.target.type === 'tool/result' && !revoked) {
      revoked = true
      await submit('delete', 'memory forget ' + next)
    }
    return result
  })
  const query = action === 'recall' ? task : action === 'show' ? 'memory show ' + next
    : action === 'list' ? 'memory list' : 'memory search parser.py'
  expect(await submit('pending', query)).not.toContain(state.replacement)
  expect(revoked).toBe(true)
})

it.each([false, true])('rebinds a lost source on a fresh pass unless concurrently forgotten (%s)', async forget => {
  const { submit, state, ctx } = await patchEnv()
  const task = 'Clean parser.py'
  await submit('original', task)
  state.execute = false
  const key = JSON.parse((await submit('list', 'memory list')).split('\n')[1]!).key
  const read = ctx.sessionQuery.readEvent.bind(ctx.sessionQuery)
  let gone = false
  let revoked = false
  vi.spyOn(ctx.sessionQuery, 'readEvent').mockImplementation(async (req, signal) => {
    if (req.sessionId === 'original') {
      if (forget && gone && !revoked) {
        revoked = true
        state.execute = false
        await submit('forget', 'memory forget ' + key)
      }
      gone = true
      throw new Error('deleted session')
    }
    return read(req, signal)
  })
  state.execute = true
  await submit('fresh', task)
  state.execute = false
  if (forget) {
    expect(revoked).toBe(true)
    expect(await submit('again', task)).toBe('')
  } else {
    expect(await submit('again', task)).toContain('"session":"fresh"')
  }
})

it('reserves room for selected user rules even when a command was ranked ahead of them', async () => {
  const { submit, state, ctx, adapter } = await patchEnv({ maxEvidence: 2, directLessonLimit: 2, preflightLessons: false })
  await submit('fix', 'Clean parser.py')
  state.replacement = '    return value.upper()'
  await submit('another', 'Uppercase parser.py')
  state.execute = false
  await submit('guide', 'memory set guide Always preserve whitespace')
  registerShellTool(ctx, () => 'ok')
  let learn = true
  vi.spyOn(adapter, 'stream').mockImplementation(async function* (o) {
    if (o.purpose === 'mindmem') {
      const frame = JSON.parse((o.messages[0]!.content[0] as { text: string }).text)
      if (frame.toolSteps) return yield* textResponse(JSON.stringify({ decision: 'store', lesson: {
        key: 'lesson:build', quote: 'Build with make', cue: 'build', evidenceSeqs: [frame.toolSteps.at(-1).seq],
      } }))
      return yield* textResponse(JSON.stringify({ tau: 'verify', S: learn ? [] : ['lesson:build', 'guide'], V: [] }))
    }
    if (learn && !o.messages.some(m => m.role === 'tool')) return yield* toolCallResponse('build', 'run_shell', { cmd: 'make' })
    yield* textResponse('Build with make')
  })
  await submit('build', 'Build')
  learn = false
  const recall = await submit('read', 'Uppercase parser.py')
  expect(recall).toContain('Always preserve whitespace')
  expect(recall).toContain(state.replacement)
  expect(recall).not.toContain('Build with make')
})

it('keeps a forgotten patch deleted when a pending successful replay finishes', async () => {
  const { state, submit } = await patchEnv()
  const task = 'Trim parser.py'
  await submit('first', task)
  state.execute = false
  const key = JSON.parse((await submit('list', 'memory list')).split('\n')[1]!).key
  state.execute = true
  state.onTest = async () => {
    state.execute = false
    expect(await submit('delete', 'memory forget ' + key)).toContain('removed')
  }
  expect(await submit('repeat', task)).toContain(state.replacement)
  expect(await submit('after', task)).toBe('')
})

it('prefers the named relative path to a newer suffix match', async () => {
  const { state, dir, submit } = await patchEnv()
  mkdirSync(join(dir, 'tests'))
  state.file = 'tests/parser.py'
  writeFileSync(join(dir, state.file), 'def test(value):\n    return value')
  await submit('testfile', 'Normalize tests')
  state.file = 'parser.py'
  state.replacement = '    return value.upper()'
  await submit('rootfile', 'Normalize library')
  state.execute = false
  const result = await submit('target', 'Update tests/parser.py for new syntax')
  expect(result).toContain('"file":"tests/parser.py"')
  expect(result).not.toContain(state.replacement)
})

it('surfaces a failed checker edit only as negative evidence for the same request and input', async () => {
  const { state, submit, dir } = await patchEnv({ learnPatchFailures: true, directLessonLimit: 3 })
  const task = 'Clean parser.py'
  state.receipt = '{"verified":false,"reason":"regression"}\n[exit code: 1]'
  state.reply = 'The regression still fails.'
  await submit('failed', task)
  state.execute = false
  const read = await submit('again', task)
  expect(read).toContain('"rejectedEdits":')
  expect(read).toContain('"reason":"regression"')
  expect(read).toContain(state.replacement)
  expect(read).not.toContain('"historicalPatch":')
  expect(await submit('other', 'Format parser.py')).toBe('')
  expect(await submit('optout', 'Do it without using memory')).toBe('')
  writeFileSync(join(dir, state.file), 'different release')
  expect(await submit('new', task)).toBe('')
})

it('requires explicit failure learning and a typed terminal checker result', async () => {
  for (const [enabled, receipt] of [
    [false, '{"verified":false,"reason":"syntax"}\n[exit code: 1]'],
    [true, '{"verified":false,"reason":"syntax"}'],
    [true, '{"verified":false,"reason":"timeout"}\n[exit code: 1]'],
    [true, '[exit code: 1]'],
  ] as const) {
    const { state, submit } = await patchEnv({ learnPatchFailures: enabled })
    state.receipt = receipt
    await submit('failed', 'Clean parser.py')
    state.execute = false
    expect(await submit('again', 'Clean parser.py')).toBe('')
  }
})

it('requires a trusted checker to enable learning and drops sensitive attempts', async () => {
  await expect(createEnv([], { learnPatchFailures: true })).rejects.toThrow('verifiedPatchTools')
  const { state, submit } = await patchEnv({ learnPatchFailures: true })
  state.receipt = memory.patchRejection('syntax')
  state.replacement = 'password = "example-password-12345"'
  await submit('first', 'Trim parser.py')
  state.execute = false
  expect(await submit('read', 'memory list')).not.toContain('lesson:rejected-')
})

it.each(['failed', 'passed', 'incomplete', 'malformed', 'inverted', 'sensitive'])('learns from two consecutive checks ending in %s', async outcome => {
  const { state, submit, adapter } = await patchEnv({ learnPatchFailures: true })
  const task = 'Trim parser.py'
  state.receipt = memory.patchRejection('range')
  const followup = outcome === 'passed' ? '{"verified":true}' :
    outcome === 'malformed' ? memory.patchRejection('format') :
      outcome === 'inverted' ? memory.patchRejection('range') :
        outcome === 'incomplete' ? 'timeout' : memory.patchRejection('regression')
  let count = 0
  vi.spyOn(adapter, 'stream').mockImplementation(async function* () {
    if (count >= 2) return yield* textResponse('Done checking.')
    const retry = count++ > 0
    if (retry) state.receipt = followup
    const patch = retry && outcome === 'malformed' ? null : {
      first: 2, last: !retry ? 10 : outcome === 'inverted' ? 1 : 2,
      replacement: !retry ? '    return value' : outcome === 'sensitive' ? 'password = "example-password-12345"' : state.replacement,
    }
    yield* toolCallResponse('try' + count, 'test_edit', { file: state.file, patch })
  })
  await submit('first', task)
  const recalled = await submit('next', task)
  if (outcome === 'incomplete' || outcome === 'sensitive') expect(recalled).toBe('')
  if (outcome === 'passed') {
    expect(recalled).toContain('"historicalPatch"')
    expect(recalled).not.toContain('rejectedEdits')
  }
  if (['failed', 'inverted', 'malformed'].includes(outcome)) {
    expect(recalled).toContain('"reason":"range"')
    expect(recalled).not.toContain('"reason":"regression"')
    const key = JSON.parse(recalled.split('\n')[1]!).key
    expect(await submit('delete', 'memory forget ' + key)).toContain('removed')
    expect(await submit('gone', task)).toBe('')
  }
})

it('suppresses rejected edits when the same request succeeds and evicts them first', async () => {
  const { state, submit } = await patchEnv({ learnPatchFailures: true, directLessonLimit: 3, maxEntries: 2, consolidateEvery: 2, consolidationWindow: 2 })
  const task = 'Trim parser.py'
  state.receipt = memory.patchRejection('regression')
  await submit('first', task)
  state.receipt = '{"verified":true}'
  state.replacement = '    return value.rstrip()'
  expect(await submit('fixed', task)).toContain('rejectedEdits')
  state.execute = false
  const next = await submit('next', task)
  expect(next).toContain('historicalPatch')
  expect(next).not.toContain('rejectedEdits')
  state.execute = true
  await submit('other', 'Clean code')
  state.execute = false
  const listing = await submit('list', 'memory list')
  expect(listing).not.toContain('rejectedEdits')
  expect(listing.match(/"historicalPatch"/gu)).toHaveLength(2)
})

it.each([true, false])('binds a tentative explanation to the checker event (pass=%s)', async pass => {
  const { state, submit, ctx, dir } = await patchEnv({ learnPatchFailures: true })
  const task = 'Clean parser.py'
  const basis = { stage: 'original', exception: 'AttributeError', member: 'loose', line: 2 }
  const hypothesis = { wrongAssumption: 'The node has a loose flag.', appliesWhen: 'The node carries a tight flag.' }
  const review = { basis, hypothesis }
  state.receipt = pass ? JSON.stringify({ verified: true, review })
    : JSON.stringify({ verified: false, reason: 'regression', review }) + '\n[exit code: 1]'
  await submit('first', task)
  state.execute = false
  const read = await submit('again', task)
  expect(read).toContain('"wrongAssumption"')
  expect(read).toContain('"member":"loose"')
  expect(read).toContain(pass ? '"historicalPatch"' : '"rejectedEdits"')
  expect(read).not.toContain(pass ? '"rejectedEdits"' : '"historicalPatch"')
  const query = ctx.sessionQuery.readEvent.bind(ctx.sessionQuery)
  const mock = vi.spyOn(ctx.sessionQuery, 'readEvent').mockImplementation(async (req, signal) => {
    const res = await query(req, signal)
    if (res.target.type === 'tool/result') throw new Error('missing checker receipt')
    return res
  })
  expect(await submit('missing', task)).toBe('')
  mock.mockRestore()
  writeFileSync(join(dir, state.file), 'different version')
  expect(await submit('changed', task)).not.toContain('wrongAssumption')
})

it('pairs the original rejected edit with the newer diagnosis of that failure and rechecks both receipts', async () => {
  const { adapter, ctx, submit, state } = await patchEnv({ learnPatchFailures: true })
  let count = 0
  vi.spyOn(adapter, 'stream').mockImplementation(async function* () {
    if (count >= 2) return yield* textResponse('Still failing.')
    count++
    const review = memory.patchReview({
      stage: count === 1 ? 'original' : 'rejected', exception: 'AttributeError', member: count === 1 ? 'size' : 'loose',
    }, { wrongAssumption: count === 1 ? 'Size is a field.' : 'Loose is a field.', appliesWhen: 'Check Node.' })
    state.receipt = memory.patchRejection('regression', review)
    yield* toolCallResponse('draft' + count, 'test_edit', {
      file: state.file, patch: { first: 2, last: 2, replacement: '    return v.' + (count === 1 ? 'loose' : 'tight') },
    })
  })
  const task = 'Repair parser.py'
  await submit('first', task)
  const read = await submit('next', task)
  expect(read).toContain('return v.loose')
  expect(read).not.toContain('return v.tight')
  expect(read).toContain('Loose is a field.')
  const anchors = JSON.parse(read.split('\n')[1]!).evidenceSeqs
  expect(anchors).toHaveLength(4)
  const query = ctx.sessionQuery.readEvent.bind(ctx.sessionQuery)
  vi.spyOn(ctx.sessionQuery, 'readEvent').mockImplementation(async (req, signal) => {
    if (req.seq === anchors[3]) throw new Error('missing follow-up result')
    return query(req, signal)
  })
  expect(await submit('after', task)).toBe('')
})

it('can recall a verified edit without its diagnosis when failure learning is off', async () => {
  const { state, submit } = await patchEnv({ learnPatchFailures: false })
  state.receipt = memory.patchVerified(memory.patchReview({ stage: 'original', exception: 'ValueError' },
    { wrongAssumption: 'Every field exists.', appliesWhen: 'Missing keys are allowed.' }))
  await submit('first', 'Clean parser.py')
  state.execute = false
  const read = await submit('again', 'Clean parser.py')
  expect(read).toContain('historicalPatch')
  expect(read).not.toContain('Missing keys')
})

it('adds a missing diagnosis once when the same patch passes again, retaining replay feedback', async () => {
  const { state, submit } = await patchEnv({ learnPatchFailures: true })
  const task = 'Clean parser.py'
  await submit('first', task)
  for (const condition of ['Missing keys are allowed.', 'New guess.']) {
    state.receipt = memory.patchVerified(memory.patchReview({ stage: 'original', exception: 'ValueError' },
      { wrongAssumption: 'Every field exists.', appliesWhen: condition }))
    await submit('checked-' + condition.length, task)
  }
  state.execute = false
  const read = await submit('again', task)
  expect(read).toContain('Missing keys are allowed.')
  expect(read).not.toContain('New guess.')
  expect(read).toContain('"successCount":2')
})

it('keeps replay feedback bound to the file fingerprint that passed, including changes during a call', async () => {
  const { state, dir, submit } = await patchEnv({ learnPatchFailures: true })
  const task = 'Repair parser.py'
  await submit('first', task)
  const path = join(dir, state.file)
  const original = readFileSync(path, 'utf8')
  state.receipt = memory.patchRejection('regression')
  writeFileSync(path, original + '\n# different input')
  await submit('other', task)
  writeFileSync(path, original)
  state.onTest = async () => { writeFileSync(path, 'during check') }
  await submit('during', task)
  writeFileSync(path, original)
  state.execute = false
  const read = await submit('again', task)
  expect(read).toContain('historicalPatch')
  expect(read).not.toContain('failureCount')
})

it('shows current patch support separately from a tentative explanation and updates it after replays', async () => {
  const { state, dir, submit } = await patchEnv({ learnPatchFailures: true, calibratePatches: true })
  const task = 'Trim parser.py'
  const review = memory.patchReview({ stage: 'original', exception: 'AssertionError' },
    { wrongAssumption: 'All values are clean.', appliesWhen: 'Input is text.' })
  state.receipt = memory.patchVerified(review)
  await submit('initial', task)
  const recalled = await submit('verify', task)
  expect(recalled).toContain('"sameRequest":true')
  expect(recalled).toContain('"passes":1')
  expect(recalled).toContain('Input is text.')
  expect(recalled).not.toContain('All values are clean.')
  state.execute = false
  expect(await submit('verified', task)).toContain('"passes":2')
  const other = await submit('reference', 'Split parser.py')
  expect(other).toContain('"sameRequest":false')
  expect(other).not.toContain('Input is text.')
  expect(await submit('list', 'memory list')).toContain('All values are clean.')
  writeFileSync(join(dir, state.file), 'new version')
  expect(await submit('stale', task)).toContain('"sameVersion":false')
})

it('presents a counterexample without the failed explanation and withholds disputed conditions after recovery', async () => {
  const { state, submit } = await patchEnv({ learnPatchFailures: true, calibratePatches: true })
  const task = 'Clean parser.py'
  const review = memory.patchReview({ stage: 'original', exception: 'TypeError' },
    { wrongAssumption: 'Ignore null.', appliesWhen: 'Always safe.' })
  state.receipt = memory.patchVerified(review)
  await submit('first', task)
  state.receipt = memory.patchRejection('regression', review)
  await submit('reject', task)
  state.execute = false
  const rejected = await submit('negative', task)
  expect(rejected).toContain('rejectedEdits')
  expect(rejected).toContain('"passes":0')
  expect(rejected).toContain('TypeError')
  expect(rejected).not.toContain('Always safe.')
  state.execute = true
  state.receipt = memory.patchVerified(review)
  await submit('retry', task)
  state.execute = false
  const read = await submit('after', task)
  expect(read).toContain('historicalPatch')
  expect(read).toContain('"failures":1')
  expect(read).not.toContain('Always safe.')
})

it('requires a designated checker for patch calibration', async () => {
  await expect(createEnv([], { calibratePatches: true })).rejects.toThrow('verifiedPatchTools')
})

it('separates a checker outage from a measured failure even without retaining failed drafts', async () => {
  const { state, submit } = await patchEnv({ calibratePatches: true })
  const task = 'Clean parser.py'
  await submit('first', task)
  state.receipt = '[timed out after 5s]'
  await submit('outage', task)
  state.receipt = memory.patchRejection('regression')
  expect(await submit('failure', task)).toContain('historicalPatch')
  state.execute = false
  expect(await submit('later', task)).toBe('')
})

it('prefers reliable exact edits over untried alternatives from a more recent successful repair', async () => {
  const { state, submit } = await patchEnv({ calibratePatches: true })
  const task = 'Clean parser.py'
  const first = state.replacement
  await submit('one', task)
  await submit('two', task)
  state.replacement = '    return value.lower()'
  await submit('three', task)
  state.execute = false
  const result = await submit('read', task)
  expect(result).toContain(first)
  expect(result).not.toContain(state.replacement)
})

it('lets another task read the edit without changing the original checks, even on the same file', async () => {
  const { state, submit } = await patchEnv({ calibratePatches: true, directLessonLimit: 4 })
  const original = 'Trim parser.py'
  const another = 'Validate parser.py'
  await submit('original', original)
  state.receipt = memory.patchRejection('regression')
  expect(await submit('other-rejection', another)).toContain('"sameRequest":false')
  state.execute = false
  expect(await submit('still-valid', original)).toContain('"passes":1,"failures":0')
  state.execute = true
  state.receipt = memory.patchVerified()
  await submit('other-success', another)
  const before = await submit('exact-replay', original)
  expect(before).toContain('"sameRequest":true,"sameVersion":true,"passes":1')
  state.execute = false
  const after = await submit('after', original)
  expect(after).toContain('"sameRequest":true,"sameVersion":true,"passes":2')
  expect(after).toContain('"sameRequest":false,"sameVersion":true,"passes":1')
})

it('remembers a verified rejection predating the first pass of the very same edit', async () => {
  const { state, submit } = await patchEnv({ learnPatchFailures: true, calibratePatches: true })
  const task = 'Clean parser.py'
  state.receipt = memory.patchRejection('regression')
  await submit('fail', task)
  state.receipt = memory.patchVerified(memory.patchReview({ stage: 'original', exception: 'TypeError' },
    { wrongAssumption: 'Ignore null.', appliesWhen: 'Always safe.' }))
  await submit('pass', task)
  state.execute = false
  const read = await submit('inspect', task)
  expect(read).toContain('"passes":1,"failures":1')
  expect(read).not.toContain('Always safe.')
  expect(read).not.toContain('rejectedEdits')
})

it('removes the effect of a forgotten rejection before returning the pending calibration', async () => {
  const { ctx, state, submit } = await patchEnv({ calibratePatches: true, learnPatchFailures: true })
  const task = 'Trim parser.py'
  state.receipt = memory.patchRejection('regression')
  await submit('negative', task)
  const key = JSON.parse((await submit('list', 'memory list')).split('\n')[1]!).key
  state.receipt = memory.patchVerified()
  await submit('positive', task)
  state.execute = false
  const read = ctx.sessionQuery.readEvent.bind(ctx.sessionQuery)
  let revoked = false
  vi.spyOn(ctx.sessionQuery, 'readEvent').mockImplementation(async (req, signal) => {
    const result = await read(req, signal)
    if (req.sessionId === SessionId('negative') && result.target.type === 'tool/result' && !revoked) {
      revoked = true
      await submit('delete', 'memory forget ' + key)
    }
    return result
  })
  const text = await submit('pending', task)
  expect(revoked).toBe(true)
  expect(text).toContain('"passes":1,"failures":0')
})

it('stops patch feedback and capture when a later message changes the request in one turn', async () => {
  const { ctx, dir, adapter, state, submit } = await patchEnv({ calibratePatches: true, learnPatchFailures: true })
  const task = 'Trim parser.py'
  await submit('original', task)
  const entered = Promise.withResolvers<void>()
  const proceed = Promise.withResolvers<void>()
  registerShellTool(ctx, async () => {
    entered.resolve()
    await proceed.promise
    return 'ready'
  })
  state.receipt = memory.patchRejection('regression')
  let stage = 0
  vi.spyOn(adapter, 'stream').mockImplementation(async function* (o) {
    if (o.purpose === 'mindmem') return yield* textResponse('{"decision":"skip"}')
    if (stage++ === 0) return yield* toolCallResponse('wait', 'run_shell', { cmd: 'prepare' })
    if (stage === 2) return yield* toolCallResponse('edit', 'test_edit', {
      file: state.file, patch: { first: 2, last: 2, replacement: state.replacement },
    })
    yield* textResponse('Done.')
  })
  const { agent } = await ctx.agents.create({
    sessionId: SessionId('changing'), agentOptions: { provider: 'mock', model: 'mock' }, meta: { cwd: dir },
  })
  const user = (text: string) => createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } })
  agent.followup(user(task))
  await entered.promise
  agent.steer(user('Change parser.py to validate the input instead.'))
  proceed.resolve()
  await agent.whenIdle()
  await memory.whenPublished(agent.session)
  expect(stage).toBe(3)
  const records = await submit('list', 'memory list')
  expect(records).toContain('historicalPatch')
  expect(records).not.toContain('rejectedEdits')
  expect(records).not.toContain('failureCount')
})

it('reconstructs a measured path and a tentative event from the checker only for the same source and task', async () => {
  const { state, dir, submit } = await patchEnv({ learnPatchFailures: true, calibratePatches: true })
  const task = 'Trim text in parser.py'
  const execution = { lines: [2], truncated: false }
  const cause = { event: 1, explanation: 'The original return preserves outer whitespace.' }
  const review = memory.patchReview({ stage: 'original', exception: 'AssertionError', execution }, {
    wrongAssumption: 'All text is trimmed upstream.', appliesWhen: 'Whitespace at the edges is insignificant.', cause,
  })
  state.receipt = memory.patchVerified(review)
  await submit('collect', task)
  state.execute = false
  const read = await submit('reuse', task)
  expect(read).toContain(JSON.stringify(execution))
  expect(read).toContain(JSON.stringify(cause))
  expect(await submit('changed-task', 'Split text in parser.py')).not.toContain(cause.explanation)
  writeFileSync(join(dir, state.file), 'def clean(value):\n    return str(value)')
  const stale = await submit('changed-file', task)
  expect(stale).not.toContain(cause.explanation)
  expect(stale).not.toContain(JSON.stringify(execution))
})
