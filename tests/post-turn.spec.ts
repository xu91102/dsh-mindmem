import { mkdtempSync, mkdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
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
  const steerEnv = await createEnv([])
  const toolStarted = Promise.withResolvers<void>()
  const releaseTool = Promise.withResolvers<void>()
  registerShellTool(steerEnv.ctx, async () => {
    toolStarted.resolve()
    await releaseTool.promise
    return 'steered ok'
  })
  vi.spyOn(steerEnv.adapter, 'stream').mockImplementation(async function* (options) {
    if (options.purpose === 'mindmem') {
      yield* textResponse(JSON.stringify({ decision: 'skip' }))
      return
    }
    const toolCount = options.messages.filter(m => m.role === 'tool').length
    if (toolCount === 0) { yield* toolCallResponse('st1', 'run_shell', { cmd: 'run' }); return }
    yield* textResponse('Completed steered turn.')
  })
  const handle = await steerEnv.ctx.agents.create({
    sessionId: SessionId('steer-multi'), agentOptions: { provider: 'mock', model: 'mock' }, meta: { cwd: steerEnv.dir },
  })
  handle.agent.followup(createUserMessage({ content: [{ type: 'text', text: 'Run check' }], source: { kind: 'user' } }))
  await toolStarted.promise
  handle.agent.steer(createUserMessage({ content: [{ type: 'text', text: '请不要记住这件事' }], source: { kind: 'user' } }))
  handle.agent.steer(createUserMessage({ content: [{ type: 'text', text: '继续运行即可' }], source: { kind: 'user' } }))
  releaseTool.resolve()
  await handle.agent.whenIdle()
  await new Promise(resolve => setTimeout(resolve, 40))
  expect(steerEnv.adapter.requests.filter(r => r.purpose === 'mindmem')).toHaveLength(0)
})

it.each([false, true])('cancels a staged automatic write on later refusal with image = %s', async image => {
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
  agent.steer(createUserMessage({ content: [{ type: 'text', text: '请不要记住这件事' }, ...(image ? [ref] : [])],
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
