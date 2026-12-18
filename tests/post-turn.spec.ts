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
  autoExtract: false,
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
      if (!frame.toolSteps) return yield* textResponse('{"decision":"temporary"}')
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

it.skipIf(process.platform === 'win32')('rechecks the referenced symlink on retarget, deletion and workspace escape', async () => {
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
  try {
    symlinkSync(join(outsideFile, 'secret.txt'), join(env.dir, 'escaped-link.txt'))
  } catch (error) {
    if (process.platform !== 'win32') throw error
  }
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
  { image: false, refusal: '请记住：算了。还是帮我打个包。' },
  { image: false, refusal: '刚才那条仅本次有效', decision: 'temporary' },
  { image: false, refusal: '继续运行检查', decision: 'skip', keep: true },
])('rechecks a staged automatic write on a later message $refusal with image = $image', async row => {
  const { image, refusal } = row
  const quote = '本项目默认用 pnpm'
  const env = await createEnv([
    JSON.stringify({ decision: 'store', scope: 'durable', remember: { key: 'pkg', kind: 'project', cue: 'package manager', quote } }),
    toolCallResponse('call', 'run_shell', { cmd: 'check' }),
    JSON.stringify({ decision: row.decision ?? 'skip', tau: 'No applicable memory', S: [], V: [] }), 'OK', 'OK',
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
  await memory.whenPublished(agent.session)
  expect(JSON.stringify(agent.session.snapshotEvents())).toContain('memory update scheduled')
  const stored = (await env.send('audit', 'memory list')).mindmem.join('')
  if (row.keep) expect(stored).toContain(quote)
  else expect(stored).toContain('No verified')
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
      if (frame.task === 'Remember: use npm. Just reply OK.') {
        return yield* textResponse('{"acknowledgeOnly":true,"tau":"No applicable memory","S":[],"V":[]}')
      }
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
  malformed = false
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
  expect(budgets).toEqual([baseConfig.maxTokens])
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
    onTest: async () => {}, hypothesis: '',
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
    if (o.purpose === 'mindmem') return yield* textResponse('{"picks":[2]}')
    if (state.execute && !o.messages.some(m => m.role === 'tool')) {
      yield* toolCallResponse('edit', 'test_edit', {
        ...(state.hypothesis ? { hypothesis: { wrongAssumption: state.hypothesis, appliesWhen: 'Plain text' } } : {}),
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

it('counts rechecked edits independent of model wording while retaining signed call anchors', async () => {
  const { state, submit } = await patchEnv({ learnPatchFailures: true, calibratePatches: true, directLessonLimit: 4 })
  const task = 'Trim whitespace in the parser'
  state.hypothesis = 'The original input had no spaces'
  await submit('original', task)
  state.hypothesis = 'The input was assumed to be clean'
  await submit('recheck', task)
  state.execute = false
  const text = await submit('inspect', task)
  expect(text).toContain('"passes":2')
  expect(text.match(/"historicalPatch"/gu)).toHaveLength(1)
})

it('keeps distinct verified patches behind identical replies and honors the selected ID', async () => {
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

it('separates the measured failure of an edit from the basis of the initial hypothesis', async () => {
  const { state, submit, dir } = await patchEnv({ learnPatchFailures: true, calibratePatches: true })
  const task = 'Fix the parser'
  const review = memory.patchReview({ stage: 'original', exception: 'TypeError' },
    { wrongAssumption: 'The input is text.', appliesWhen: 'Always safe.' })
  const observed = { exception: 'AttributeError' as const, member: 'strip', execution: {
    lines: [2], truncated: false, edit: { first: 2, last: 2, inserted: 1, reached: true },
    frames: [{ call: 1, tests: [false] }],
  } }
  state.receipt = memory.patchRejection('regression', review, observed)
  await submit('measured', task)
  state.execute = false
  const read = await submit('repeat', task)
  const row = JSON.parse(read.split('\n')[1]!)
  expect(row.rejectedEdits[0].observedFailure).toEqual(observed)
  expect(row.patchSupport.observation.exception).toBe('TypeError')
  expect(read).not.toContain('Always safe.')
  expect(await submit('different-task', 'Sort parser fields')).not.toContain('observedFailure')
  writeFileSync(join(dir, state.file), 'def clean(text):\n    return text')
  expect(await submit('different-version', task)).not.toContain('observedFailure')
})

it('omits a path measured against different replacement coordinates', async () => {
  const { state, submit } = await patchEnv({ learnPatchFailures: true })
  state.receipt = memory.patchRejection('regression', undefined, { exception: 'ValueError', execution: {
    lines: [3], truncated: false, edit: { first: 3, last: 3, inserted: 1, reached: true },
  } })
  await submit('reject', 'Repair the parser')
  state.execute = false
  const text = await submit('query', 'Repair the parser')
  expect(text).toContain('rejectedEdits')
  expect(text).not.toContain('observedFailure')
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

it.each(['malformed', 'other file', 'other check'])('keeps the first usable counterexample after a draft with %s evidence', async first => {
  const { state, submit, adapter, dir } = await patchEnv({ learnPatchFailures: true, directLessonLimit: 4 })
  writeFileSync(join(dir, 'other.py'), 'def clean(value):\n    return value')
  const check = 'a'.repeat(64)
  let attempt = 0
  vi.mocked(adapter.stream).mockImplementation(async function* () {
    if (++attempt > 3) return yield* textResponse('Done checking.')
    const initial = attempt === 1
    state.receipt = attempt === 3 ? memory.patchVerified(undefined, check)
      : memory.patchRejection(initial && first === 'malformed' ? 'format' : 'regression', undefined, undefined,
        initial && first === 'other check' ? 'b'.repeat(64) : check)
    yield* toolCallResponse('try' + attempt, 'test_edit', {
      file: initial && first === 'other file' ? 'other.py' : state.file,
      patch: { first: 2, last: initial && first === 'malformed' ? 1 : 2,
        replacement: initial ? '    return value.upper()' : attempt === 2 ? '    return value.lower()' : state.replacement },
    })
  })
  await submit('repair', 'Trim parser.py')
  const stored = await submit('audit', 'memory list')
  expect(stored).toContain('lesson:patch-')
  expect(stored).toContain('lesson:rejected-')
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

it('keeps each failed draft with its own outcome and rechecks both receipts', async () => {
  const { adapter, ctx, submit, state } = await patchEnv({ learnPatchFailures: true })
  let count = 0
  vi.spyOn(adapter, 'stream').mockImplementation(async function* () {
    if (count >= 2) return yield* textResponse('Still failing.')
    count++
    const review = memory.patchReview({
      stage: count === 1 ? 'original' : 'rejected', exception: 'AttributeError', member: count === 1 ? 'size' : 'loose',
    }, { wrongAssumption: count === 1 ? 'Size is a field.' : 'Loose is a field.', appliesWhen: 'Check Node.' })
    state.receipt = memory.patchRejection('regression', review,
      { exception: 'AttributeError', member: count === 1 ? 'loose' : 'tight' })
    yield* toolCallResponse('draft' + count, 'test_edit', {
      file: state.file, patch: { first: 2, last: 2, replacement: '    return v.' + (count === 1 ? 'loose' : 'tight') },
    })
  })
  const task = 'Repair parser.py'
  await submit('first', task)
  const read = await submit('next', task)
  expect(read).toContain('return v.loose')
  expect(JSON.parse(read.split('\n')[1]!).rejectedEdits).toMatchObject([
    { patch: { replacement: '    return v.loose' }, observedFailure: { member: 'loose' } },
    { patch: { replacement: '    return v.tight' }, observedFailure: { member: 'tight' } },
  ])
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

it('lets the selector compare replays alongside a more recent successful repair', async () => {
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

it('lets the selector choose a compatible older patch even when another request matches literally', async () => {
  const { adapter, state, submit } = await patchEnv()
  const original = state.replacement
  await submit('first', 'Normalize input')
  state.replacement = '    return value.lower()'
  await submit('second', 'Fix parser.py')
  state.execute = false
  let menu = ''
  vi.mocked(adapter.stream).mockImplementation(async function* (opts) {
    if (opts.purpose !== 'mindmem') return yield* textResponse('OK')
    const first = opts.messages[0]!.content[0]!
    if (first.type !== 'text') throw Error('Expected a selection menu')
    menu = first.text
    yield* textResponse('{"picks":[2]}')
  })
  const output = await submit('repeat', 'Fix parser.py')
  expect(menu).toContain(original)
  expect(menu).toContain(state.replacement)
  expect(output).toContain(original)
  expect(output).not.toContain(state.replacement)
  vi.mocked(adapter.stream).mockImplementation(async function* (opts) {
    yield* textResponse(opts.purpose === 'mindmem' ? '{"picks":[3]}' : 'OK')
  })
  expect(await submit('invalid', 'Fix parser.py')).toBe('')
})

it('synthesizes cited conditions across authorized projects and drops stale or invented evidence', async () => {
  const from = mkdtempSync(join(tmpdir(), 'source-case-'))
  const to = mkdtempSync(join(tmpdir(), 'other-case-'))
  onTestFinished(() => { for (const dir of [from, to]) rmSync(dir, { recursive: true, force: true }) })
  const { state, send, adapter } = await patchEnv({
    lessonLinks: [{ from, to }], learnPatchFailures: true, synthesizeRepairs: true, autoExtract: false, timeoutMs: 1800,
  })
  const review = memory.patchReview({ stage: 'original', exception: 'TypeError' },
    { wrongAssumption: 'Every input is text.', appliesWhen: 'The input may be null.' })!
  writeFileSync(join(from, state.file), 'def clean(value):\n    return value')
  state.receipt = memory.patchRejection('regression', review)
  await memory.whenPublished((await send('miss', 'Fix empty cells', from)).agent.session)
  state.replacement = '    return value.strip() if value is not None else None'
  state.receipt = memory.patchVerified(review)
  await memory.whenPublished((await send('pass', 'Accept optional text', from)).agent.session)
  state.execute = false
  let slow = false
  let invalid = false
  let mutate = false
  let menu = ''
  vi.spyOn(adapter, 'stream').mockImplementation(async function* (o) {
    if (o.purpose !== 'mindmem') return yield* textResponse('Done.')
    const block = o.messages[0]!.content[0]!
    if (block.type !== 'text') throw Error()
    menu = block.text
    const { cases } = JSON.parse(menu)
    if (slow) await new Promise(resolve => setTimeout(resolve, 780))
    if (mutate) writeFileSync(join(from, state.file), '# new release')
    return yield* textResponse(JSON.stringify({
      condition: 'Optional text properties', counterexample: 'Blank text differs from missing data',
      verify: 'Check empty, absent and valid values', passed: cases.find((x: { passed: boolean }) => x.passed).id,
      failed: invalid ? 999 : cases.find((x: { passed: boolean }) => !x.passed).id,
    }))
  })
  const recall = async (id: string) => (await send(id, 'Parse optional attributes', to)).mindmem.join('')
  const hint = await recall('transfer')
  expect(hint).toContain('Optional text properties')
  expect(hint).toContain('counterexample')
  for (const secret of [from, state.replacement, state.file, 'Fix empty cells']) expect(menu + hint).not.toContain(secret)
  slow = true
  expect(await recall('late-transfer')).toBe('')
  slow = false
  invalid = true
  expect(await recall('bad-citation')).toBe('')
  invalid = false
  mutate = true
  expect(await recall('race')).toBe('')
  expect(await recall('stale')).toBe('')
})

it.skipIf(process.platform !== 'darwin' || !process.env.MINDMEM_TEST_PYTHON)(
  'resolves approved peer checker profiles on DSH inspection and revokes stale or unlinked evidence', async () => {
    const { realpathSync } = await import('node:fs')
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'mindmem-peer-')))
    onTestFinished(() => { vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true }) })
    const current = join(home, 'active.json')
    const origin = join(home, 'source.json')
    const from = join(home, 'source')
    const to = join(home, 'destination')
    mkdirSync(from)
    mkdirSync(to)
    const original = 'def clean(value):\n    return value\n'
    const file = join(from, 'one.py')
    writeFileSync(file, original)
    writeFileSync(join(to, 'two.py'), 'def normalize(word):\n    return word\n')
    const source = { root: from, python: process.env.MINDMEM_TEST_PYTHON, file: 'one.py', line: 2,
      test: "from one import clean\nassert clean(' a ') == 'a'\nassert clean(None) is None" }
    const target = { root: to, python: process.env.MINDMEM_TEST_PYTHON, file: 'two.py', line: 2,
      test: "from two import normalize\nassert normalize(' z ') == 'z'" }
    const authorized = { ...target, learnFrom: [{ root: from, profile: origin }] }
    const configure = (value: object, path = current) => writeFileSync(path, JSON.stringify(value), { mode: 0o600 })
    configure(source, origin)
    configure(source)
    vi.stubEnv('MINDMEM_AGENT_PROFILE', current)
    const { ctx, send, adapter } = await createEnv([], {
      verifiedPatchTools: ['mindmem_check'], directLessonLimit: 6, learnPatchFailures: true,
      synthesizeRepairs: true, reviewPatchRetention: true,
    })
    await ctx.plugin(await import('../src/checker.ts'), { profile: current })
    const menus: string[] = []
    const fix = '    return value.strip() if value is not None else None'
    const advice = 'Does the input permit missing text?'
    let learning = true
    let stage = 0
    let duringRequest = () => {}
    vi.spyOn(adapter, 'stream').mockImplementation(async function* (o) {
      if (o.purpose === 'mindmem') {
        const block = o.messages[0]!.content[0]!
        if (block.type !== 'text') throw Error()
        const input = JSON.parse(block.text)
        if (input.checkedEdits) return yield* textResponse('{"decision":"remember","keep":[1,2]}')
        if (!input.target) return yield* textResponse('{"decision":"skip"}')
        menus.push(block.text)
        duringRequest()
        const byOutcome = (passed: boolean) => input.cases.find((c: { passed: boolean }) => c.passed === passed)?.id
        return yield* textResponse(JSON.stringify({ passed: byOutcome(true), failed: byOutcome(false),
          event: input.target.events[0].event, condition: 'Whitespace around optional text',
          counterexample: 'Missing text cannot be stripped', verify: advice }))
      }
      if (learning && stage < 2) {
        const id = ++stage
        return yield* toolCallResponse('check-' + id, 'mindmem_check', {
          file: 'one.py', patch: { first: 2, last: 2, replacement: id === 1 ? '    return value.strip()' : fix },
          hypothesis: { wrongAssumption: id === 1 ? 'Every input is text.' : 'Missing words are not empty words. '.repeat(8).trim(),
            appliesWhen: 'Missing values are permitted.' },
        })
      }
      if (!learning && !stage++) return yield* toolCallResponse('inspect', 'mindmem_inspect', {})
      yield* textResponse(learning ? 'Private original summary.' : 'Inspected only.')
    })
    await memory.whenPublished((await send('origin', 'Normalize padded words in one.py', from)).agent.session)
    learning = false
    const inspect = async (id: string) => {
      stage = 0
      const { events, agent } = await send(id, 'Review optional word cleanup', to)
      await memory.whenPublished(agent.session)
      return JSON.stringify(events.filter(e => e.type === 'tool/result'))
    }
    configure(target)
    expect(await inspect('no-link')).not.toContain(advice)
    configure(authorized)
    expect(await inspect('approved')).toContain(advice)
    expect(JSON.parse(menus[0]!).cases).toMatchObject([{ sameInput: 1 }, { sameInput: 1 }])
    expect(JSON.parse(menus[0]!).cases).toEqual(expect.arrayContaining([
      expect.objectContaining({ passed: true, failedCheck: expect.objectContaining({ phase: 'priorRejection',
        moved: 'later', reached: true }) }),
      expect.objectContaining({ passed: false, failedCheck: expect.objectContaining({ phase: 'candidate', reached: true }) }),
    ]))
    for (const secret of [home, from, 'one.py', 'assert clean', 'Private original', 'value.strip()', 'Normalize padded']) {
      expect(menus.join('')).not.toContain(secret)
    }
    writeFileSync(file, original.replace('    return value', fix))
    expect(await inspect('applied')).toContain(advice)
    writeFileSync(file, original + '# new release')
    expect(await inspect('stale')).not.toContain(advice)
    writeFileSync(file, original)
    configure({ ...source, test: source.test + '\nassert True' }, origin)
    expect(await inspect('reconfigured')).not.toContain(advice)
    configure(source, origin)
    expect(menus).toHaveLength(2)
    duringRequest = () => configure(target)
    expect(await inspect('revoked')).not.toContain(advice)
    expect(menus).toHaveLength(3)
    expect(await inspect('revoked-followup')).not.toContain(advice)
    expect(menus).toHaveLength(3)
  })

it.skipIf(process.platform !== 'darwin' || !process.env.MINDMEM_TEST_PYTHON)(
  'grounds advice in the checker result only after an authorized inspection and revokes it if the target changes', async () => {
    const { ctx, adapter, dir, state, submit, send } = await patchEnv({
      verifiedPatchTools: ['test_edit', 'mindmem_check'], learnPatchFailures: true, synthesizeRepairs: true, timeoutMs: 1800,
    })
    const { realpathSync } = await import('node:fs')
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'mindmem-config-')))
    const profile = join(home, 'profile.json')
    onTestFinished(() => rmSync(home, { recursive: true, force: true }))
    writeFileSync(profile, JSON.stringify({ root: realpathSync(dir), file: state.file, line: 2,
      python: process.env.MINDMEM_TEST_PYTHON, test: "from parser import clean\nassert clean(' a ') == 'a'" }), { mode: 0o600 })
    await ctx.plugin(await import('../src/checker.ts'), { profile })
    state.receipt = memory.patchVerified(memory.patchReview({ stage: 'original', exception: 'AssertionError' },
      { wrongAssumption: 'Whitespace is meaningful.', appliesWhen: 'Text may be padded.' }))
    await submit('pass', 'Trim strings')
    let stage = 0
    let change = false
    const menus: string[] = []
    vi.mocked(adapter.stream).mockImplementation(async function* (o) {
      if (o.purpose === 'mindmem') {
        const block = o.messages[0]!.content[0]!
        if (block.type !== 'text') throw Error()
        if (!JSON.parse(block.text).target) return yield* textResponse('{"decision":"skip"}')
        menus.push(block.text)
        // Inspection runs after retrieval. A response beyond the earlier selection slice is still usable.
        if (!change) await new Promise(resolve => setTimeout(resolve, 780))
        if (change) writeFileSync(join(dir, state.file), 'def clean(value):\n    return value.strip()')
        return yield* textResponse(JSON.stringify({ probe: 1, event: 1, question: 'Is padding meaningful?', verify: 'Try spaces.' }))
      }
      if (stage++ === 0) return yield* toolCallResponse('inspect', 'mindmem_inspect', {})
      yield* textResponse('Unverified')
    })
    const read = async (id: string, prompt: string) => {
      stage = 0
      const { events, agent } = await send(id, prompt)
      await memory.whenPublished(agent.session)
      return JSON.stringify(events.filter(e => e.type === 'tool/result'))
    }
    expect(await read('read', 'Check normalization')).toContain('Is padding meaningful?')
    expect(menus).toHaveLength(1)
    expect(JSON.parse(menus[0]!).target.events[0]).toMatchObject({ event: 1, line: 2, source: '    return value' })
    expect(menus[0]).not.toContain('assert clean')
    expect(await read('skip', 'Check without using memory')).not.toContain('Is padding meaningful?')
    expect(menus).toHaveLength(1)
    change = true
    expect(await read('changed', 'Check again')).not.toContain('Is padding meaningful?')
    expect(menus).toHaveLength(2)
  })

it.each([
  { result: { decision: 'remember', keep: [1, 2] }, positive: true, negative: true },
  { result: { decision: 'remember', keep: [2] }, positive: true, negative: false },
  { result: { decision: 'remember', keep: [1] }, positive: false, negative: true },
  { result: { decision: 'skip' }, positive: false, negative: false },
  { result: { decision: 'remember', keep: [2, 3] }, positive: false, negative: false },
  { result: { decision: 'remember', keep: [2, 2] }, positive: false, negative: false },
  { result: { decision: 'remember', keep: [2], verified: true }, positive: false, negative: false },
])('lets the model select durable checker evidence once after a retry ($result)', async ({ result, positive, negative }) => {
  const { state, adapter, submit } = await patchEnv({ learnPatchFailures: true, reviewPatchRetention: true })
  let stage = 0
  const decisions: string[] = []
  vi.mocked(adapter.stream).mockImplementation(async function* (opts) {
    if (opts.purpose === 'mindmem') {
      const content = opts.messages[0]!.content[0]!
      if (content.type !== 'text') throw Error()
      decisions.push(content.text)
      return yield* textResponse(JSON.stringify(result))
    }
    if (++stage > 2) return yield* textResponse('Completed the requested check.')
    state.receipt = stage === 1 ? memory.patchRejection('regression', undefined, { exception: 'TypeError' }) : memory.patchVerified()
    return yield* toolCallResponse('edit-' + stage, 'test_edit', {
      file: state.file, patch: { first: 2, last: 2, replacement: stage === 1 ? '    return value.lower()' : state.replacement },
    })
  })
  const task = 'Trim text in the parser'
  await submit('fix', task)
  expect(decisions).toHaveLength(1)
  expect(JSON.parse(decisions[0]!)).toMatchObject({ task, checkedEdits: [
    { id: 1, rejected: { reason: 'regression', observedFailure: { exception: 'TypeError' } } },
    { id: 2, verified: { patch: { replacement: state.replacement } } },
  ] })
  const listing = await submit('list', 'memory list')
  expect(listing.includes('historicalPatch')).toBe(positive)
  expect(listing.includes('rejectedEdits')).toBe(negative)
})

it('requires an assigned checker when model review of patch retention is enabled', async () => {
  await expect(createEnv([], { reviewPatchRetention: true })).rejects.toThrow('verifiedPatchTools')
})

it('waits for the retention decision before ending a successful turn and ignores a changing source', async () => {
  const { adapter, state, send, dir, submit } = await patchEnv({ reviewPatchRetention: true })
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  let completed = false
  vi.mocked(adapter.stream).mockImplementation(async function* (opts) {
    if (opts.purpose === 'mindmem') {
      entered.resolve()
      await release.promise
      return yield* textResponse('{"decision":"remember","keep":[1]}')
    }
    if (!opts.messages.some(m => m.role === 'tool' || m.source?.kind === 'mindmem')) {
      return yield* toolCallResponse('fix', 'test_edit', {
        file: state.file, patch: { first: 2, last: 2, replacement: state.replacement },
      })
    }
    yield* textResponse('Checked')
  })
  const pending = send('changes', 'Clean text').then(value => { completed = true; return value })
  await entered.promise
  const early = completed
  writeFileSync(join(dir, state.file), 'def clean(value):\n    return str(value)')
  release.resolve()
  await memory.whenPublished((await pending).agent.session)
  expect(early).toBe(false)
  expect(await submit('inspect', 'memory list')).not.toContain('historicalPatch')
})

it.skipIf(process.platform !== 'darwin' || !process.env.MINDMEM_TEST_PYTHON)(
  'shows the latest structural rejection without attributing an older failed execution to it', async () => {
    const { ctx, adapter, dir, state, send } = await patchEnv({ verifiedPatchTools: ['mindmem_check'] })
    const { realpathSync } = await import('node:fs')
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'mindmem-constraints-')))
    const profile = join(home, 'check.json')
    onTestFinished(() => rmSync(home, { recursive: true, force: true }))
    writeFileSync(profile, JSON.stringify({ root: realpathSync(dir), file: state.file, line: 2,
      python: process.env.MINDMEM_TEST_PYTHON, test: "from parser import clean\nassert clean(' a ') == 'a'" }), { mode: 0o600 })
    await ctx.plugin(await import('../src/checker.ts'), { profile })
    const hypothesis = { wrongAssumption: 'Only the case differs.', appliesWhen: 'Input has uppercase letters.',
      cause: { event: 1, explanation: 'The return preserves the original case.' } }
    const checked = (id: string, replacement: string) => toolCallResponse(id, 'mindmem_check', {
      file: state.file, patch: { first: 2, last: 2, replacement }, hypothesis,
    })
    const calls = [
      checked('fail', '    return value.lower()'),
      toolCallResponse('after-fault', 'mindmem_inspect', { read: [], span: { first: 2, last: 8 } }),
      toolCallResponse('same-preview', 'mindmem_inspect', {
        draft: { first: 1, last: 2, replacement: 'def clean(value):\n    return value.lower()' },
      }),
      toolCallResponse('changed-preview', 'mindmem_inspect', {
        draft: { first: 2, last: 2, replacement: '    return value.strip()' },
      }),
      toolCallResponse('equivalent', 'mindmem_check', {
        file: state.file, patch: { first: 1, last: 2, replacement: 'def clean(value):\n    return value.lower()' },
      }),
      checked('invalid', '    return value'),
      toolCallResponse('after-noop', 'mindmem_inspect', {}),
      checked('success', '    return value.strip()'),
      toolCallResponse('after-success', 'mindmem_inspect', {}),
    ]
    vi.mocked(adapter.stream).mockImplementation(async function* (o) {
      if (o.purpose === 'mindmem') return yield* textResponse('{"decision":"skip"}')
      yield* calls.shift() ?? textResponse('Checked.')
    })
    const { events, agent } = await send('corrections', 'Test a change to trim strings')
    await memory.whenPublished(agent.session)
    const results = events.filter(e => e.type === 'tool/result').map(e => JSON.stringify(e))
    const inspections = events.flatMap(event => {
      if (event.type !== 'tool/result') return []
      const block = event.data.message.content[0]
      return block?.type === 'text' && block.text.startsWith('{') && block.text.includes('"evidence":')
        ? [JSON.parse(block.text)] : []
    })
    expect(inspections.map(row => row.priorHypothesis)).toEqual([hypothesis, hypothesis, hypothesis, undefined, undefined])
    expect(results[1]).toContain('rejected')
    expect(results[1]).toContain('preview')
    expect(results[1]).toContain('window')
    expect(results[1]).toContain('maxLast')
    expect(results[0]).not.toContain('sameAsLastRejectedFile')
    const previews = inspections.flatMap(row => row.draftPreview ?? [])
    expect(previews).toEqual([
      { executed: false, first: 1, last: 2, inserted: 2, sameAsLastRejectedFile: true },
      { executed: false, first: 2, last: 2, inserted: 1, sameAsLastRejectedFile: false },
    ])
    expect(results[4]).toContain('sameAsLastRejectedFile')
    expect(results[5]).not.toContain('sameAsLastRejectedFile')
    expect(results[6]).toContain('maxLast')
    expect(results[6]).toContain('unchanged')
    expect(results[6]).not.toContain('reached')
    expect(results[8]).not.toContain('maxLast')
  })

it.skipIf(process.platform !== 'darwin' || !process.env.MINDMEM_TEST_PYTHON)(
  'binds an inspected hypothesis to a measured rejection on the same request, source and profile', async () => {
    const { ctx, adapter, dir, state, send } = await patchEnv({ verifiedPatchTools: ['mindmem_check'] })
    const { realpathSync } = await import('node:fs')
    const root = realpathSync(dir)
    const profile = root + '.json'
    onTestFinished(() => rmSync(profile, { force: true }))
    const configure = (extra = '') => writeFileSync(profile, JSON.stringify({
      root, file: state.file, line: 2, python: process.env.MINDMEM_TEST_PYTHON,
      test: "from parser import clean\nassert clean(' a ') == 'a'" + extra,
    }), { mode: 0o600 })
    configure()
    await ctx.plugin(await import('../src/checker.ts'), { profile })
    const check = (id: string, event = 1) => toolCallResponse(id, 'mindmem_check', {
      file: state.file, patch: { first: 2, last: 2, replacement: '    return value.lower()' },
      hypothesis: { wrongAssumption: 'Case matters.', appliesWhen: 'Input contains letters.',
        cause: { event, explanation: 'The input is unmodified.' } },
    })
    const inspect = (id: string) => toolCallResponse(id, 'mindmem_inspect', {})
    const calls = [
      () => check('bad-citation', 23), () => inspect('unreviewed'),
      () => check('before-test'), () => { configure('\nassert True'); return inspect('changed-test') },
      () => check('before-source'), () => {
        writeFileSync(join(root, state.file), 'def clean(value):\n    return str(value)\n')
        return inspect('changed-source')
      },
      () => check('before-turn'),
    ]
    vi.mocked(adapter.stream).mockImplementation(async function* (o) {
      if (o.purpose === 'mindmem') return yield* textResponse('{"decision":"skip"}')
      yield* calls.shift()?.() ?? textResponse('No change verified.')
    })
    const { agent } = await send('bound', 'Test a change')
    await memory.whenPublished(agent.session)
    calls.push(() => inspect('changed-turn'))
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'Test again' }], source: { kind: 'user' } }))
    await agent.whenIdle()
    const results = agent.session.snapshotEvents().filter(e => e.type === 'tool/result')
    expect(results).toHaveLength(8)
    for (const [i, event] of results.entries()) {
      const block = event.data.message.content[0]
      if (block?.type !== 'text') throw Error('Missing result')
      if (i % 2) {
        const row = JSON.parse(block.text)
        expect(row).not.toHaveProperty('priorHypothesis')
        expect(!!row.evidence.rejected).toBe(i === 1)
      } else {
        expect(block.text).toContain('"reason":"regression"')
        expect(block.text.includes('"review":')).toBe(i !== 0)
      }
    }
  })

it.skipIf(process.platform !== 'darwin' || !process.env.MINDMEM_TEST_PYTHON)(
  'rechecks a context-rich edit and recalls only its verified effective span and measured outcome', async () => {
    const { ctx, adapter, dir, state, submit, send } = await patchEnv({
      verifiedPatchTools: ['mindmem_check'], learnPatchFailures: true, calibratePatches: true,
    })
    const { realpathSync } = await import('node:fs')
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'mindmem-trim-')))
    const profile = join(home, 'check.json')
    onTestFinished(() => { vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true }) })
    writeFileSync(profile, JSON.stringify({ root: realpathSync(dir), file: state.file, line: 2,
      python: process.env.MINDMEM_TEST_PYTHON, test: "from parser import clean\nassert clean(' a ') == 'a'" }), { mode: 0o600 })
    vi.stubEnv('MINDMEM_AGENT_PROFILE', profile)
    const content = 'def clean(value):\n    # notes\n    return value\n\n# end'
    writeFileSync(join(dir, state.file), content)
    await ctx.plugin(await import('../src/checker.ts'), { profile })
    const patch = { first: 1, last: 5, replacement: content.replace('return value', 'return value.strip()') }
    const call = toolCallResponse('clean', 'mindmem_check', { file: state.file, patch })
    let done = false
    vi.mocked(adapter.stream).mockImplementation(async function* (opts) {
      if (opts.purpose === 'mindmem') return yield* textResponse('{"decision":"skip"}')
      if (!done) { done = true; return yield* call }
      yield* textResponse('Verified in the checker.')
    })
    const { events, agent } = await send('long-context', 'Trim strings')
    await memory.whenPublished(agent.session)
    const raw = events.find(e => e.type === 'tool/result')!
    expect(raw.data.message.content[0]).toMatchObject({ text: expect.stringContaining('"omitted":{"leading":2,"trailing":2}') })
    expect(readFileSync(join(dir, state.file), 'utf8')).toBe(content)
    const hint = await submit('recall-context', 'Trim strings')
    expect(hint).toContain('"first":3,"last":3')
    expect(hint).toContain('return value.strip()')
    expect(hint).not.toContain('# end')
    writeFileSync(join(dir, state.file), '# comment\n' + content)
    const moved = await submit('moved-source', 'Handle padding')
    expect(moved).toContain('"matchingRange":{"first":4,"last":4}')
    expect(moved).toContain('"sameVersion":false')
    writeFileSync(join(dir, state.file), content + '\n    return value')
    expect(await submit('ambiguous', 'Handle padding')).not.toContain('matchingRange')
  })

it.skipIf(process.platform !== 'darwin' || !process.env.MINDMEM_TEST_PYTHON).each([false, true, 'syntax'] as const)(
  'uses a failed local attempt from a different version only as a cited question under the same checked profile, retry %s', async retry => {
    const { realpathSync } = await import('node:fs')
    const { ctx, dir, adapter, send } = await createEnv([], {
      verifiedPatchTools: ['mindmem_check'], directLessonLimit: 5, learnPatchFailures: true,
      synthesizeRepairs: true, reviewPatchRetention: true, calibratePatches: true,
    })
    const home = realpathSync(dir)
    const cwd = join(home, 'work')
    mkdirSync(cwd)
    const file = join(cwd, 'one.py')
    const profile = join(home, 'profile.json')
    const configure = (extra = '') => writeFileSync(profile, JSON.stringify({
      root: cwd, file: 'one.py', line: 2, python: process.env.MINDMEM_TEST_PYTHON,
      test: "from one import clean\nassert clean(' x ') == 'x'" + extra,
    }), { mode: 0o600 })
    const code = 'def clean(value):\n    return value\n'
    writeFileSync(file, code)
    configure()
    vi.stubEnv('MINDMEM_AGENT_PROFILE', profile)
    onTestFinished(() => { vi.unstubAllEnvs() })
    await ctx.plugin(await import('../src/checker.ts'), { profile })
    const menus: string[] = []
    const syntax = retry === 'syntax'
    const initial = syntax ? '    return value.lstrip(' : '    return value.lstrip()'
    const mistake = syntax ? 'The first draft left a parenthesis open.' : 'Only the left end matters.'
    let remaining = retry ? 2 : 1
    let inspect = false
    const question = 'Is whitespace on both sides significant?'
    vi.spyOn(adapter, 'stream').mockImplementation(async function* (o) {
      if (o.purpose === 'mindmem') {
        const block = o.messages[0]!.content[0]!
        if (block.type !== 'text') throw Error()
        const data = JSON.parse(block.text)
        if (data.checkedEdits) return yield* textResponse('{"decision":"remember","keep":[1]}')
        if (!data.target) return yield* textResponse('{"decision":"skip"}')
        menus.push(block.text)
        return yield* textResponse(JSON.stringify({ decision: 'probe', probe: 1, event: data.target.events[0].event,
          question, verify: 'Compare the two ends.' }))
      }
      if (remaining) {
        const again = retry && remaining === 1
        remaining--
        return yield* toolCallResponse(again ? 'retry' : 'bad', 'mindmem_check', {
          file: 'one.py', patch: { first: 2, last: 2, replacement: again ? '    return value.rstrip()' : initial },
          hypothesis: { wrongAssumption: again ? mistake : 'Only the left end matters.', appliesWhen: 'Both ends matter.' },
        })
      }
      if (inspect) {
        inspect = false
        return yield* toolCallResponse('look', 'mindmem_inspect', {})
      }
      yield* textResponse('No confirmed change.')
    })
    await memory.whenPublished((await send('try', 'Trim the value', cwd)).agent.session)
    // The actor can weigh an already supplied counterexample against the original check.
    inspect = true
    const same = await send('unchanged-input', 'Trim the value', cwd)
    await memory.whenPublished(same.agent.session)
    expect(same.mindmem.join('')).toContain('lstrip')
    if (syntax) {
      const row = JSON.parse(same.mindmem.find(line => line.includes('"rejectedEdits":'))!.split('\n')[1]!)
      expect(row.rejectedEdits[0]).toMatchObject({ reason: 'syntax', observedFailure: { exception: 'SyntaxError', line: 2 } })
      expect(row.rejectedEdits[1]).toMatchObject({ reason: 'regression', observedFailure: { exception: 'AssertionError' } })
      expect(row.patchSupport).toMatchObject({ sameVersion: true, sameCheck: true, failures: 2, passes: 0, tentativeMistake: mistake })
      expect(row.patchSupport).not.toHaveProperty('tentativeCondition')
    }
    expect(menus).toHaveLength(0)
    const run = async (id: string) => {
      inspect = true
      const { mindmem, events, agent } = await send(id, 'Handle padded input after an upgrade', cwd)
      await memory.whenPublished(agent.session)
      expect(mindmem.join('')).not.toContain('lstrip')
      return JSON.stringify(events.filter(event => event.type === 'tool/result'))
    }
    writeFileSync(file, code.replace('return value', 'return str(value)'))
    const different = await run('different')
    expect(different).toContain(question)
    const { failedRetry } = JSON.parse(menus[0]!).cases[0]
    if (retry) {
      expect(failedRetry).toMatchObject({ phase: 'candidate', reached: true })
      expect(different).toContain('failedRetry')
    } else expect(failedRetry).toBeUndefined()
    expect(JSON.parse(menus[0]!).cases).toMatchObject([{ passed: false, differentVersion: true,
      wrongAssumption: mistake }])
    expect(menus[0]).not.toMatch(/lstrip|rstrip|assert clean|No confirmed change|one\.py/u)
    configure('\nassert True')
    expect(await run('other-check')).not.toContain(question)
    expect(menus).toHaveLength(1)
    configure()
    const original = ctx.sessionQuery.readEvent.bind(ctx.sessionQuery)
    vi.spyOn(ctx.sessionQuery, 'readEvent').mockImplementation(async (options, signal) => {
      const result = await original(options, signal)
      if (result.target.type === 'tool/result') throw Error('Anchor revoked')
      return result
    })
    expect(await run('lost-receipt')).not.toContain(question)
    expect(menus).toHaveLength(1)
  })

it.skipIf(process.platform !== 'darwin' || !process.env.MINDMEM_TEST_PYTHON)(
  'credits a rephrased replay only for a unique profile-bound candidate and prioritizes exact requests', async () => {
    const { ctx, adapter, dir, state, submit } = await patchEnv({
      verifiedPatchTools: ['mindmem_check'], learnPatchFailures: true, calibratePatches: true,
      directLessonLimit: 6, maxContextBytes: 16000,
    })
    const { realpathSync } = await import('node:fs')
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'mindmem-replay-')))
    const profile = join(home, 'check.json')
    onTestFinished(() => { vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true }) })
    const configure = (expected: string) => writeFileSync(profile, JSON.stringify({
      root: realpathSync(dir), file: state.file, line: 2, python: process.env.MINDMEM_TEST_PYTHON,
      test: "from parser import clean\nassert clean(' a ') == " + JSON.stringify(expected),
    }), { mode: 0o600 })
    configure('a')
    vi.stubEnv('MINDMEM_AGENT_PROFILE', profile)
    await ctx.plugin(await import('../src/checker.ts'), { profile })
    const original = 'Trim parser strings'
    let patch = { first: 2, last: 2, replacement: state.replacement }
    vi.mocked(adapter.stream).mockImplementation(async function* (opts) {
      if (opts.purpose === 'mindmem') return yield* textResponse('{"decision":"skip"}')
      if (state.execute && !opts.messages.some(m => m.role === 'tool')) {
        return yield* toolCallResponse('clean', 'mindmem_check', { file: state.file, patch })
      }
      yield* textResponse('Checked.')
    })
    const support = async (id: string) => {
      state.execute = false
      const text = await submit(id, original)
      state.execute = true
      const rows = text.split('\n').slice(1).map(line => JSON.parse(line).patchSupport)
      return rows.filter(row => row.sameRequest)
    }
    await submit('first', original)
    patch = { ...patch, replacement: "    return value.strip(' ')" }
    await submit('other-bytes', 'Trim regular spaces')
    expect(await support('inspect-other-bytes')).toMatchObject([{ passes: 1, failures: 0 }])
    // Two proposals can produce identical tested bytes even if their ranges differ.
    patch = { ...patch, first: 1, replacement: 'def clean(value):\n' + state.replacement }
    expect(await submit('paraphrase', 'Remove padding around the parsed value')).toContain('"sameRequest":false')
    expect(await support('inspect-replay')).toMatchObject([{ sameCheck: true, passes: 2, failures: 0 }])
    await submit('ambiguous', 'Strip the input')
    expect(await support('inspect-ambiguous')).toMatchObject([{ passes: 2 }])
    await submit('exact', original)
    expect(await support('inspect-exact')).toMatchObject([{ passes: 3 }])
    configure(' a')
    expect(await submit('other-check', 'Remove trailing padding')).toContain('"sameCheck":false')
    configure('a')
    expect(await support('inspect-restored')).toMatchObject([{ sameCheck: true, passes: 3, failures: 0 }])
  })

it('withholds a rejected edit if the host changes its check while the selector is deciding', async () => {
  const { realpathSync } = await import('node:fs')
  const { digest, loadProfile } = await import('../plugins/mindmem/check.ts')
  const { adapter, dir, state, submit } = await patchEnv({
    reviewPatchRecall: true, learnPatchFailures: true, calibratePatches: true,
  })
  const root = realpathSync.native(dir)
  const profile = root + '.json'
  const configure = (test: string) => writeFileSync(profile, JSON.stringify({
    root, file: state.file, line: 2, python: process.execPath, test,
  }), { mode: 0o600 })
  vi.stubEnv('MINDMEM_AGENT_PROFILE', profile)
  onTestFinished(() => { vi.unstubAllEnvs(); rmSync(profile, { force: true }) })
  const original = "assert clean(' x ') == 'x'"
  configure(original)
  const check = digest(JSON.stringify(loadProfile(profile, dir)))
  state.receipt = memory.patchRejection('regression', undefined, { exception: 'AssertionError' }, check)
  const task = 'Clean parser.py'
  await submit('failed', task)
  state.execute = false
  let selections = 0
  vi.mocked(adapter.stream).mockImplementation(async function* (o) {
    if (o.purpose !== 'mindmem') return yield* textResponse('Done.')
    if (++selections === 1) configure("assert clean(' x ') == ' x'")
    yield* textResponse('{"picks":[1]}')
  })
  expect(await submit('changed', task)).toBe('')
  expect(selections).toBe(1)
  configure(original)
  expect(await submit('restored', task)).toContain(state.replacement)
})

it('lets the model decline even one checked patch without changing the stored outcome', async () => {
  const { adapter, state, submit } = await patchEnv({ reviewPatchRecall: true })
  await submit('first-pass', 'Trim whitespace')
  state.execute = false
  const menus: string[] = []
  let picks: number[] = []
  vi.mocked(adapter.stream).mockImplementation(async function* (o) {
    if (o.purpose !== 'mindmem') return yield* textResponse('Done.')
    const block = o.messages[0]!.content[0]!
    if (block.type !== 'text') throw Error('Missing menu')
    menus.push(block.text)
    yield* textResponse(JSON.stringify({ picks }))
  })
  expect(await submit('declined', 'Describe whitespace')).not.toContain(state.replacement)
  picks = [2]
  expect(await submit('invented', 'Another question')).not.toContain(state.replacement)
  picks = [1]
  expect(await submit('accepted', 'Remove outer spaces')).toContain(state.replacement)
  expect(menus).toHaveLength(3)
  expect(JSON.parse(menus[0]!).menu[0].support).toMatchObject({ sameRequest: false, passes: 1, failures: 0 })
  await expect(createEnv([], { reviewPatchRecall: true })).rejects.toThrow('reviewPatchRecall')
})

it.skipIf(process.platform !== 'darwin' || !process.env.MINDMEM_TEST_PYTHON).each([false, true])(
  'lets the model reconsider the first hint on a measured rejection once per turn (saved result %s)', async saved => {
    const { ctx, adapter, dir, state, submit, send } = await patchEnv({
      verifiedPatchTools: ['test_edit', 'mindmem_check'], learnPatchFailures: true, synthesizeRepairs: true,
    })
    const { realpathSync } = await import('node:fs')
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'mindmem-retry-')))
    const profile = join(home, 'profile.json')
    onTestFinished(() => rmSync(home, { recursive: true, force: true }))
    writeFileSync(profile, JSON.stringify({ root: realpathSync(dir), file: state.file, line: 2,
      python: process.env.MINDMEM_TEST_PYTHON, test: saved
        ? "from parser import clean\nv = clean(' a ')\nassert v == 'a'\nassert clean(None) is None"
        : "from parser import clean\nassert clean(' a ') == 'a'\nassert clean(None) is None" }), { mode: 0o600 })
    await ctx.plugin(await import('../src/checker.ts'), { profile })
    state.receipt = memory.patchVerified(memory.patchReview({ stage: 'original', exception: 'AssertionError' },
      { wrongAssumption: 'Whitespace is meaningful.', appliesWhen: 'Text may be padded.' }))
    await submit('other-check', 'Clean strings')
    const calls = [toolCallResponse('before', 'mindmem_inspect', {}),
      ...(saved ? [toolCallResponse('still-early', 'mindmem_check', {
        file: state.file, patch: { first: 2, last: 2, replacement: '    return value.lower()' },
      }), toolCallResponse('unattributed', 'mindmem_inspect', {})] : []),
      toolCallResponse('attempt', 'mindmem_check', {
        file: state.file, patch: { first: 2, last: 2, replacement: state.replacement },
      }),
      toolCallResponse('reconsider', 'mindmem_inspect', {}),
      toolCallResponse('preview', 'mindmem_inspect', { span: { first: 2, last: 2 } }),
    ]
    const menus: string[] = []
    vi.mocked(adapter.stream).mockImplementation(async function* (o) {
      if (o.purpose !== 'mindmem') return yield* calls.shift() ?? textResponse('No passing check.')
      const block = o.messages[0]!.content[0]!
      if (block.type !== 'text') throw Error()
      const { target } = JSON.parse(block.text)
      if (!target) return yield* textResponse('{"decision":"skip"}')
      menus.push(block.text)
      return yield* textResponse(JSON.stringify({ probe: 1, event: target.rejected?.failure.firstEvent ?? 1,
        question: target.rejected ? 'Do missing values reach strip?' : 'Is padding expected?', verify: 'Check input types.' }))
    })
    const { events, agent } = await send('after-rejection', 'Check text cleanup')
    await memory.whenPublished(agent.session)
    const replies = events.filter(e => e.type === 'tool/result').map(e => JSON.stringify(e))
    if (saved) expect(replies[2]).toContain('assertion')
    else expect(replies[0]).toContain('Is padding expected?')
    expect(replies.at(-2)).toContain('Do missing values reach strip?')
    expect(replies.at(-1)).not.toContain('Do missing values reach strip?')
    expect(menus).toHaveLength(saved ? 1 : 2)
    expect(JSON.parse(menus.at(-1)!).target.rejected).toMatchObject({
      failure: { firstEvent: 2, moved: 'later' }, exception: 'AttributeError',
      events: [{ event: 1, line: '+1' }, { event: 2, line: '+1', source: state.replacement, frame: { call: 2 } }],
    })
    expect(menus.join('')).not.toContain('assert clean')
  })

it.skipIf(process.platform !== 'darwin' || !process.env.MINDMEM_TEST_PYTHON).each(['source', 'profile', 'unchanged'])(
  'binds a passing check to the inspected input when the turn continues (%s)', async change => {
    const { ctx, dir, adapter, state, send } = await patchEnv({ verifiedPatchTools: ['mindmem_check'] })
    const { realpathSync } = await import('node:fs')
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'mindmem-pass-')))
    onTestFinished(() => rmSync(home, { recursive: true, force: true }))
    const profile = join(home, 'profile.json')
    const settings = { root: realpathSync(dir), file: state.file, line: 2, python: process.env.MINDMEM_TEST_PYTHON,
      test: "from parser import clean\nassert clean(' a ') == 'a'" }
    writeFileSync(profile, JSON.stringify(settings), { mode: 0o600 })
    await ctx.plugin(await import('../src/checker.ts'), { profile })
    let step = 0
    vi.mocked(adapter.stream).mockImplementation(async function* (o) {
      if (o.purpose === 'mindmem') return yield* textResponse('{"decision":"skip"}')
      if (++step === 1) return yield* toolCallResponse('pass', 'mindmem_check', {
        file: state.file, patch: { first: 2, last: 2, replacement: state.replacement },
      })
      if (step === 2) {
        if (change === 'source') writeFileSync(join(dir, state.file), 'def clean(value):\n    return value  # raw')
        if (change === 'profile') writeFileSync(profile, JSON.stringify({ ...settings, test: settings.test + "\nassert clean(' b ') == 'b'" }))
        return yield* toolCallResponse('inspect', 'mindmem_inspect', {})
      }
      return yield* textResponse('Done.')
    })
    const { events } = await send('same-turn', 'Check the parser')
    const replies = events.filter(e => e.type === 'tool/result').map(e => JSON.stringify(e))
    expect(replies[0]).toContain('verified')
    expect(replies[1]).toContain('coordinates')
    const notices = events.filter(e => e.type === 'user/message' && JSON.stringify(e).includes('No successful mindmem_check'))
    expect(notices).toHaveLength(change === 'unchanged' ? 0 : 1)
  })

it.each(['pnpm test', 'pnpm --filter @scope/app test', 'pnpm test -- --coverage.thresholds.lines=80'])(
  'anchors the workspace manifest and reports changes for %s', async cmd => {
  const env = await createEnv([])
  const pkgPath = join(env.dir, 'package.json')
  writeFileSync(pkgPath, JSON.stringify({ name: 'demo', scripts: { test: 'vitest run' } }))
  registerShellTool(env.ctx, () => 'tests passed')
  const quote = 'Run pnpm test in this package.'

  vi.spyOn(env.adapter, 'stream').mockImplementation(async function* (options) {
    if (options.purpose === 'mindmem') {
      const block = options.messages[0]!.content[0]!
      const text = block.type === 'text' ? block.text : ''
      if (text.includes('toolSteps')) {
        const steps = (JSON.parse(text) as { toolSteps: { seq: number }[] }).toolSteps
        yield* textResponse(JSON.stringify({
          decision: 'store',
          lesson: {
            key: 'lesson:bare-pnpm-test',
            slot: 'project.build_test',
            cue: 'pnpm test command',
            quote,
            evidenceSeqs: steps.map(s => s.seq),
          },
        }))
        return
      }
      yield* textResponse(JSON.stringify({ tau: 'Check package.json', S: ['lesson:bare-pnpm-test'], V: [] }))
      return
    }
    const toolCount = options.messages.filter(m => m.role === 'tool').length
    if (toolCount === 0) { yield* toolCallResponse('b1', 'run_shell', { cmd }); return }
    yield* textResponse(quote)
  })

  await env.send('m1', 'Run tests')
  await vi.waitFor(async () => {
    const listed = (await env.send('ml-' + Math.random().toString(36).slice(2), 'memory list')).mindmem.join('')
    expect(listed).toContain(quote)
    expect(listed).not.toContain('staleFiles')
  })

  writeFileSync(pkgPath, JSON.stringify({ name: 'demo', scripts: { test: 'node --test' } }))
  const listedAfter = (await env.send('ml-after', 'memory list')).mindmem.join('')
  expect(listedAfter).toContain('"staleFiles":["package.json"]')
})

it('requires an explicit model pick before showing an evicted patch and stops recommending it after failure', async () => {
  const { adapter, state, submit } = await patchEnv({
    archiveEvicted: true, reviewPatchRecall: true, maxEntries: 1, consolidateEvery: 1,
  })
  const task = 'Trim spaces in parser.py'
  const first = state.replacement
  await submit('trim', task)
  state.replacement = '    return value.lower()'
  await submit('lower', 'Lowercase parser.py input')
  state.execute = false
  let allow = false
  let offered = false
  vi.mocked(adapter.stream).mockImplementation(async function* (o) {
    if (o.purpose === 'mindmem') {
      const block = o.messages[0]!.content[0]!
      if (block.type !== 'text') throw Error('Missing menu')
      const menu = JSON.parse(block.text).menu as { id: number; edit: { patch: { replacement: string } } }[] | undefined
      const option = menu?.find(item => item.edit.patch.replacement === first)
      if (option) offered = true
      return yield* textResponse(JSON.stringify({ picks: allow && option ? [option.id] : [] }))
    }
    if (state.execute && !o.messages.some(m => m.role === 'tool')) {
      return yield* toolCallResponse('edit', 'test_edit', {
        file: state.file, patch: { first: 2, last: 2, replacement: first },
      })
    }
    yield* textResponse('Done.')
  })
  expect(await submit('decline-old', task)).not.toContain('historicalPatch')
  expect(offered).toBe(true)
  allow = state.execute = true
  state.receipt = '[exit code: 1]'
  expect(await submit('replay-old', task)).toContain(first)
  state.execute = offered = false
  expect(await submit('after-failure', task)).not.toContain(first)
  expect(offered).toBe(false)
})

it('does not accept assistant evidence removed from the model input by the byte budget', async () => {
  const { ctx, adapter, send } = await createEnv([], { maxInputBytes: 8000 })
  registerShellTool(ctx, () => 'tests passed')
  const quote = 'Use build.py for all tests.'
  let visible: string | undefined
  vi.spyOn(adapter, 'stream').mockImplementation(async function* (options) {
    if (options.purpose === 'mindmem') {
      const block = options.messages[0]!.content[0]!
      if (block.type !== 'text') return
      const frame = JSON.parse(block.text)
      visible = frame.assistantText
      yield* textResponse(JSON.stringify({ decision: 'store', lesson: {
        key: 'lesson:hidden', cue: 'test command', quote, evidenceSeqs: [frame.toolSteps.at(-1).seq],
      } }))
    } else if (!options.messages.some(message => message.role === 'tool')) {
      yield* toolCallResponse('run', 'run_shell', { cmd: 'python build.py' })
    } else {
      yield* textResponse(quote + ' repeating details'.repeat(800))
    }
  })
  const { agent } = await send('trimmed', 'Test the package')
  await memory.whenPublished(agent.session)
  expect(visible).toHaveLength(4000)
  expect(visible).not.toContain(quote)
  expect((await send('list', 'memory list')).mindmem.join('')).not.toContain(quote)
})

it('uses the source vector before aliasing a linked lesson with no lexical overlap', async () => {
  const root = mkdtempSync(join(tmpdir(), 'mindmem-linked-vector-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const from = join(root, 'source')
  const to = join(root, 'target')
  for (const dir of [from, to]) mkdirSync(dir)
  const retrieval = await import('../src/retrieval.ts')
  const load = vi.spyOn(retrieval, 'loadEncoder').mockResolvedValue({
    async encode(text: string) {
      const axis = text.includes('build') || text.includes('构建') ? 1 : 0
      return Array.from({ length: 512 }, (_, i) => Number(i === axis))
    },
    async close() {},
  })
  onTestFinished(() => { load.mockRestore() })
  const env = await createEnv([], { lessonLinks: [{ from, to }], maxCandidates: 1 })
  const quote = 'Run node build.mjs'
  registerShellTool(env.ctx, () => 'ok')
  let learning = true
  const offered: string[] = []
  vi.spyOn(env.adapter, 'stream').mockImplementation(async function* (options) {
    if (options.purpose === 'mindmem') {
      const frame = JSON.parse((options.messages[0]!.content[0] as { text: string }).text)
      if (frame.toolSteps) return yield* textResponse(JSON.stringify({ decision: 'store', lesson: {
        key: 'lesson:build', quote, cue: 'build', evidenceSeqs: [frame.toolSteps.at(-1).seq],
      } }))
      offered.push(...frame.candidates.map((c: { quote: string }) => c.quote))
      return yield* textResponse(JSON.stringify({ tau: 'verify', S: [], V: [frame.candidates[0].id] }))
    }
    if (learning && !options.messages.some(m => m.role === 'tool')) {
      return yield* toolCallResponse('builder', 'run_shell', { cmd: 'node build.mjs' })
    }
    yield* textResponse(learning ? quote : 'ok')
  })
  await memory.whenPublished((await env.send('train', 'Check build', from)).agent.session)
  learning = false
  await env.send('distractor', 'memory set style Format with black', to)
  const answer = await env.send('ask', '如何构建？', to)
  expect(offered).toEqual([quote])
  expect(answer.mindmem.join('')).toContain(quote)
})

it('keeps the matching call for parallel results when shrinking the reflection input', async () => {
  const { ctx, send, dir } = await createEnv(['done'])
  const { agent } = await send('trim-parallel', 'test')
  const { reflectTurn } = await import('../src/post-turn.ts')
  const quote = 'Use the parallel verification job'
  const trace: TurnTrace = {
    cwd: dir, userPrompt: 'test', route: { provider: 'mock', model: 'mock' }, turn: 0, suppressed: false,
    assistant: { seq: 13, time: 13, text: quote },
    tools: Array.from({ length: 12 }, (_, i) => ({
      seq: i + 1, time: i + 1, type: i < 6 ? 'tool/call' : 'tool/result',
      callId: String(i % 6), callSeq: i < 6 ? undefined : i - 5, step: 1, name: 'bash',
      isError: false, sensitive: false, summary: 'x'.repeat(500), digest: 'a'.repeat(64),
    })),
  }
  let visible: number[] = []
  const request = vi.spyOn(await import('../src/reasoner.ts'), 'request').mockImplementation(async (_ctx, _session, _route, _system, text) => {
    visible = JSON.parse(text).toolSteps.map((step: { seq: number }) => step.seq)
    return { decision: 'store', lesson: { key: 'lesson:parallel', cue: 'parallel', quote, evidenceSeqs: [12] } }
  })
  try {
    const result = await reflectTurn(ctx, agent.session, trace, [], { ...baseConfig, maxInputBytes: 5000 }, AbortSignal.timeout(1000))
    expect(visible).toContain(6)
    expect(result?.fact.evidence.map(e => e.seq)).toEqual([6, 12])
  } finally { request.mockRestore() }
})
