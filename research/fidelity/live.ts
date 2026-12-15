/**
 * Live multi-turn fidelity & task-aware comparison harness: MindMem vs Mem0 OSS 3.3.1.
 * Requires explicit opt-in via MINDMEM_FIDELITY_LIVE=yes and MAGPIE_GATEWAY_KEY.
 */
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import Commands from '@deepseek-ai/dsh-commands'
import { createUserMessage, HarnessError, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import Query from '@deepseek-ai/dsh-session-query-sqlite'
import Storage from '@deepseek-ai/dsh-storage'
import * as domains from '@deepseek-ai/dsh-storage-domain'
import * as sqlite from '@deepseek-ai/dsh-storage-sqlite/src/index.ts'
import type {} from '@deepseek-ai/dsh-tools'
import * as memory from '../../src/index.ts'
import { MockAdapter, textResponse, toolCallResponse } from '../../tests/fixtures/mock-adapter.ts'
import { model, type Cost } from '../v38/live-gateway.ts'
import { FAIR_MEM0_INSTRUCTIONS } from '../v38/requests.ts'
import {
  fidelitySuite,
  type StalenessScenario,
  type TaskLessonScenario,
} from './scenarios.ts'
import { formatFidelityMarkdown, summarizeFidelity, type FidelitySummary } from './scorer.ts'

function gatewaySend() {
  const key = process.env.MAGPIE_GATEWAY_KEY
  assert(key, 'MAGPIE_GATEWAY_KEY is required for live fidelity evaluation')
  const endpoint = 'http://127.0.0.1:3425/v1/chat/completions'
  return async (messages: { role: 'system' | 'user'; content: string }[], maxTokens = 1024, signal?: AbortSignal) => {
    const start = Date.now()
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({ model: model.replace(/^workbuddy\//u, ''), messages, max_tokens: maxTokens, temperature: 0 }),
      signal,
    })
    assert(response.ok, 'Live gateway returned status ' + response.status)
    const body = await response.json() as {
      choices?: { message?: { content?: string } }[]
      usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } | null }
    }
    const content = body.choices?.[0]?.message?.content ?? ''
    const cost: Cost = {
      stage: 'select',
      model,
      ms: Date.now() - start,
      input: body.usage?.prompt_tokens ?? 0,
      cachedInput: body.usage?.prompt_tokens_details?.cached_tokens ?? 0,
      output: body.usage?.completion_tokens ?? 0,
    }
    return { content, cost }
  }
}

async function runMindMemArm(
  sendGateway: ReturnType<typeof gatewaySend>,
): Promise<FidelitySummary> {
  const costs: Cost[] = []
  const runCase = async <T>(fn: (helpers: {
    home: string
    sendText: (session: string, text: string) => Promise<{ recalled: string }>
    runToolScenario: (scenario: TaskLessonScenario) => Promise<boolean>
    runStaleSetup: (scenario: StalenessScenario) => Promise<void>
    listMemory: () => Promise<string>
  }) => Promise<T>): Promise<T> => {
    const home = mkdtempSync(join(tmpdir(), 'mindmem-fidelity-'))
    const ctx = new Context()
    let pendingToolScenario: TaskLessonScenario | StalenessScenario | undefined
    let abortStreamReady: (() => void) | undefined
    let activePostTurnCalls = 0
    const pendingPostTurnWaiters: (() => void)[] = []
    class LiveAdapter extends MockAdapter {
      override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
        if (options.purpose === 'mindmem') {
          activePostTurnCalls++
          try {
            const message = options.messages[0]!
            const block = message.content[0]!
            assert(block.type === 'text')
            const result = await sendGateway([
              { role: 'system', content: options.system ?? '' },
              { role: 'user', content: block.text },
            ], 1024, options.signal)
            costs.push(result.cost)
            yield* textResponse(result.content)
          } finally {
            activePostTurnCalls--
            if (!activePostTurnCalls) while (pendingPostTurnWaiters.length) pendingPostTurnWaiters.shift()!()
          }
          return
        }
        if (pendingToolScenario && 'steps' in pendingToolScenario) {
          const index = options.messages.filter(item => item.role === 'tool').length
          const next = pendingToolScenario.steps[index]
          if (next) {
            yield* toolCallResponse('call-' + index, next.name, next.arguments)
            return
          }
          if (pendingToolScenario.endReason === 'error') {
            throw new Error('simulated turn failure')
          }
          if (pendingToolScenario.endReason === 'aborted' || pendingToolScenario.interrupted) {
            yield { type: 'block-start', index: 0, blockType: 'text' }
            yield { type: 'text-delta', index: 0, text: pendingToolScenario.interrupted ? pendingToolScenario.assistantReply : 'working...' }
            abortStreamReady?.()
            if (options.signal?.aborted) throw new Error('aborted')
            await new Promise((_resolve, reject) => {
              options.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
            })
            return
          }
          yield* textResponse(pendingToolScenario.assistantReply)
          return
        }
        if (pendingToolScenario && 'toolCall' in pendingToolScenario) {
          const toolCount = options.messages.filter(item => item.role === 'tool').length
          if (toolCount === 0) {
            yield* toolCallResponse('call-0', pendingToolScenario.toolCall.name, pendingToolScenario.toolCall.arguments)
            return
          }
          yield* textResponse(pendingToolScenario.assistantReply)
          return
        }
        yield* textResponse('OK')
      }
    }
    try {
      await mountAgentLoopTestDependencies(ctx, { workingDirectory: true, tools: { mode: 'native' } })
      await ctx.plugin(AgentLoop, {})
      await ctx.plugin(Commands)
      await ctx.plugin(Query, { path: ':memory:', openAt: 'never' })
      await ctx.plugin(Storage)
      await ctx.plugin(sqlite, { path: ':memory:' })
      await ctx.plugin(domains, { backend: 'sqlite' })
      let toolIndex = 0
      const register = (toolName: string) => {
        ctx.tools.register({
          name: toolName,
          description: 'Fidelity test tool ' + toolName,
          parameters: { type: 'object', additionalProperties: true },
          output: { schema: { type: 'string' }, render: (_args: unknown, value: unknown) => [{ type: 'text', text: String(value) }] },
          execute: async () => {
            if (pendingToolScenario && 'steps' in pendingToolScenario) {
              const step = pendingToolScenario.steps[toolIndex++]
              assert(step)
              if (step.isError) throw new HarnessError(step.output, 'FIDELITY_TOOL_ERROR')
              return step.output
            }
            if (pendingToolScenario && 'toolCall' in pendingToolScenario) {
              return pendingToolScenario.toolCall.output
            }
            return 'ok'
          },
        })
      }
      register('run_shell')
      register('exec_build')
      register('bundle_cmd')
      ctx.llm.registerAdapter(['live'], new LiveAdapter([]))
      await ctx.plugin(memory, {
        autoExtract: true,
        postTurnLessons: true,
        modelDirectory: '',
        consolidateEvery: 10,
        consolidationWindow: 20,
        maxEvidence: 16,
        recentTurns: 10,
        role: 'DSH coding assistant',
        maxCandidates: 20,
        simpleCandidates: 8,
        simpleMaxTokens: 1024,
        maxAgeMs: 7776000000,
        maxEntries: 96,
        maxInputBytes: 262144,
        maxContextBytes: 16384,
        maxTokens: 1024,
        timeoutMs: 60000,
      })
      const settlePostTurn = async () => {
        for (let i = 0; i < 60; i++) {
          if (activePostTurnCalls > 0) {
            await new Promise<void>(resolve => pendingPostTurnWaiters.push(resolve))
          }
          await new Promise(resolve => setTimeout(resolve, 50))
          if (!activePostTurnCalls) break
        }
      }
      const sendText = async (session: string, text: string) => {
        const { agent } = await ctx.agents.create({
          sessionId: SessionId(session), agentOptions: { provider: 'live', model: 'deepseek-v4.1-flash' }, meta: { cwd: home },
        })
        agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
        await agent.whenIdle()
        const recalled = agent.session.snapshotEvents()
          .flatMap(ev => ev.type === 'user/message' && ev.data.source.kind === 'mindmem'
            ? ev.data.content.flatMap(b => b.type === 'text' ? [b.text] : [])
            : []).join('\n')
        return { recalled }
      }
      const listMemory = async () => (await sendText('list-' + Math.random().toString(36).slice(2), 'memory list')).recalled
      const runToolScenario = async (scenario: TaskLessonScenario) => {
        pendingToolScenario = scenario
        toolIndex = 0
        const { agent } = await ctx.agents.create({
          sessionId: SessionId('tool-' + scenario.id), agentOptions: { provider: 'live', model: 'deepseek-v4.1-flash' }, meta: { cwd: home },
        })
        if (scenario.endReason === 'aborted' || scenario.interrupted) {
          const ready = new Promise<void>((resolve) => { abortStreamReady = resolve })
          agent.followup(createUserMessage({ content: [{ type: 'text', text: scenario.prompt }], source: { kind: 'user' } }))
          await ready
          agent.cancel({ kind: 'user' })
          await agent.whenIdle()
          abortStreamReady = undefined
        } else {
          agent.followup(createUserMessage({ content: [{ type: 'text', text: scenario.prompt }], source: { kind: 'user' } }))
          await agent.whenIdle()
        }
        await settlePostTurn()
        pendingToolScenario = undefined
        return (await listMemory()).includes(scenario.lessonQuote)
      }
      const runStaleSetup = async (scenario: StalenessScenario) => {
        const full = join(home, scenario.filePath)
        mkdirSync(dirname(full), { recursive: true })
        writeFileSync(full, scenario.initialContent)
        pendingToolScenario = scenario
        await sendText('stale-setup-' + scenario.id, scenario.prompt)
        await settlePostTurn()
        pendingToolScenario = undefined
        if (scenario.mutation.kind === 'edit') writeFileSync(full, scenario.mutation.nextContent)
        else unlinkSync(full)
      }
      return await fn({ home, sendText, runToolScenario, runStaleSetup, listMemory })
    } finally {
      await ctx.fiber.dispose()
      rmSync(home, { recursive: true, force: true })
    }
  }

  const paramResults = []
  for (const sc of fidelitySuite.parameterFidelity) {
    paramResults.push(await runCase(async ({ sendText }) => {
      for (const [i, turn] of sc.turns.entries()) await sendText(`t-${i}`, turn.text)
      const { recalled } = await sendText('ask', sc.question)
      return { id: sc.id, recalledText: recalled, requiredParams: sc.requiredParams, forbiddenSuperseded: sc.forbiddenSuperseded }
    }))
  }

  const overrideResults = []
  for (const sc of fidelitySuite.overrideRecovery) {
    overrideResults.push(await runCase(async ({ sendText, listMemory }) => {
      await sendText('standing', sc.standingText)
      await sendText('temp', sc.temporaryText)
      const storedText = await listMemory()
      const { recalled } = await sendText('ask', sc.question)
      return { id: sc.id, recalledText: recalled, storedText, requiredParams: sc.requiredParams, forbiddenTemporary: sc.forbiddenTemporary }
    }))
  }

  const lessonResults = []
  for (const sc of fidelitySuite.taskLessons) {
    lessonResults.push(await runCase(async ({ runToolScenario, sendText }) => {
      const captured = await runToolScenario(sc)
      const recalled = sc.followUpQuestion ? (await sendText('ask', sc.followUpQuestion)).recalled : ''
      return { id: sc.id, expectCapture: sc.expectCapture, captured, recalledText: recalled, requiredTerms: sc.requiredTerms ?? [] }
    }))
  }

  const stalenessResults = []
  for (const sc of fidelitySuite.staleness) {
    stalenessResults.push(await runCase(async ({ runStaleSetup, listMemory }) => {
      await runStaleSetup(sc)
      const listed = await listMemory()
      const stale = listed.split('\n').slice(1).flatMap((line) => {
        try { return (JSON.parse(line).staleFiles as string[] | undefined) ?? [] } catch { return [] }
      })
      return { id: sc.id, expectedPath: sc.filePath, detectedStalePaths: stale }
    }))
  }

  return summarizeFidelity({
    paramResults,
    overrideResults,
    lessonResults,
    stalenessResults,
    totalTokens: costs.reduce((sum, item) => sum + item.input + item.output, 0),
    cachedTokens: costs.reduce((sum, item) => sum + (item.cachedInput ?? 0), 0),
  })
}

async function runMem0Arm(embedPort: number, customInstructions?: string): Promise<FidelitySummary> {
  const modPath = pathToFileURL(join(process.cwd(), 'research/v38/mem0/node_modules/mem0ai/dist/oss/index.mjs')).href
  const { Memory } = await import(modPath) as {
    Memory: new (cfg: unknown) => {
      add: (msgs: { role: string; content: string }[], opts: { userId: string; infer?: boolean }) => Promise<unknown>
      search: (q: string, opts: { userId: string }) => Promise<{ results?: { memory?: string }[] }>
      getAll: (opts: { userId: string }) => Promise<{ results?: { memory?: string }[] }>
    }
  }
  const makeClient = (dir: string) => new Memory({
    version: 'v1.1',
    embedder: { provider: 'openai', config: { apiKey: 'local', model: 'qwen3', url: `http://127.0.0.1:${embedPort}/v1` } },
    llm: { provider: 'openai', config: { apiKey: process.env.MAGPIE_GATEWAY_KEY, model: 'deepseek-v4.1-flash', baseURL: 'http://127.0.0.1:3425/v1', temperature: 0 } },
    vectorStore: { provider: 'memory', config: { collectionName: 'fidelity', dimension: 1024 } },
    historyDbPath: join(dir, 'history.db'),
    ...(customInstructions ? { customInstructions } : {}),
  })

  const paramResults = []
  for (const sc of fidelitySuite.parameterFidelity) {
    const dir = mkdtempSync(join(tmpdir(), 'mem0-param-'))
    try {
      const m = makeClient(dir)
      for (const turn of sc.turns) await m.add([{ role: 'user', content: turn.text }], { userId: sc.id, infer: true })
      const hits = await m.search(sc.question, { userId: sc.id })
      const text = (hits.results ?? []).map(r => r.memory ?? '').join('\n')
      paramResults.push({ id: sc.id, recalledText: text, requiredParams: sc.requiredParams, forbiddenSuperseded: sc.forbiddenSuperseded })
    } finally { rmSync(dir, { recursive: true, force: true }) }
  }

  const overrideResults = []
  for (const sc of fidelitySuite.overrideRecovery) {
    const dir = mkdtempSync(join(tmpdir(), 'mem0-over-'))
    try {
      const m = makeClient(dir)
      await m.add([{ role: 'user', content: sc.standingText }], { userId: sc.id, infer: true })
      await m.add([{ role: 'user', content: sc.temporaryText }], { userId: sc.id, infer: true })
      const all = (await m.getAll({ userId: sc.id })).results?.map(r => r.memory ?? '').join('\n') ?? ''
      const searched = (await m.search(sc.question, { userId: sc.id })).results?.map(r => r.memory ?? '').join('\n') ?? ''
      overrideResults.push({ id: sc.id, recalledText: searched, storedText: all, requiredParams: sc.requiredParams, forbiddenTemporary: sc.forbiddenTemporary })
    } finally { rmSync(dir, { recursive: true, force: true }) }
  }

  const lessonResults = []
  for (const sc of fidelitySuite.taskLessons) {
    const dir = mkdtempSync(join(tmpdir(), 'mem0-lesson-'))
    try {
      const m = makeClient(dir)
      const transcript = sc.steps.map(s => `[tool:${s.name} err=${s.isError}] ${JSON.stringify(s.arguments)} -> ${s.output}`).join('\n')
      await m.add([
        { role: 'user', content: sc.prompt },
        { role: 'assistant', content: transcript + '\n' + sc.assistantReply },
      ], { userId: sc.id, infer: true })
      const all = (await m.getAll({ userId: sc.id })).results?.map(r => r.memory ?? '').join('\n') ?? ''
      const recalled = sc.followUpQuestion
        ? ((await m.search(sc.followUpQuestion, { userId: sc.id })).results?.map(r => r.memory ?? '').join('\n') ?? '')
        : ''
      lessonResults.push({ id: sc.id, expectCapture: sc.expectCapture, captured: Boolean(all.trim()), recalledText: recalled, requiredTerms: sc.requiredTerms ?? [] })
    } finally { rmSync(dir, { recursive: true, force: true }) }
  }

  const stalenessResults = fidelitySuite.staleness.map(sc => ({
    id: sc.id,
    expectedPath: sc.filePath,
    detectedStalePaths: [],
  }))

  return summarizeFidelity({ paramResults, overrideResults, lessonResults, stalenessResults })
}

async function main() {
  assert.equal(process.env.MINDMEM_FIDELITY_LIVE, 'yes', 'Set MINDMEM_FIDELITY_LIVE=yes to execute live evaluation')
  const embedPort = Number(process.env.PORT ?? 48626)
  const sendGateway = gatewaySend()
  const [mindmem, mem0Default, mem0Custom] = await Promise.all([
    runMindMemArm(sendGateway),
    runMem0Arm(embedPort),
    runMem0Arm(embedPort, FAIR_MEM0_INSTRUCTIONS),
  ])
  const markdown = formatFidelityMarkdown([
    { name: 'MindMem (Post-Turn + Verbatim)', summary: mindmem },
    { name: 'Mem0 OSS 3.3.1 (Default)', summary: mem0Default },
    { name: 'Mem0 OSS 3.3.1 (Fair Instructions)', summary: mem0Custom },
  ])
  console.log(markdown)
  console.log('\n' + JSON.stringify({ mindmem, mem0Default, mem0Custom }, null, 2))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main()
}
