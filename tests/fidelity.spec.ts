import { mkdtempSync, mkdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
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
import * as memory from '../src/index.ts'
import { fidelitySuite } from '../research/fidelity/scenarios.ts'
import { lessonMessages, runMem0Arm } from '../research/fidelity/live.ts'
import {
  formatFidelityMarkdown,
  scoreOverrideRecovery,
  scoreParameterFidelity,
  scoreStaleness,
  scoreTaskLessons,
  summarizeFidelity,
} from '../research/fidelity/scorer.ts'
import { MockAdapter, textResponse, toolCallResponse } from './fixtures/mock-adapter.ts'

it('refuses a sensitive task prompt before sending it to a comparator', () => {
  const scenario = { ...fidelitySuite.taskLessons[0]!, prompt: 'API_KEY="example123"' }
  expect(() => lessonMessages(scenario)).toThrow('Sensitive task prompt')
})

it.each(['assistant', 'result', 'arguments'])('keeps quoted credentials in %s out of comparator input', source => {
  const scenario = fidelitySuite.taskLessons[0]!
  const step = scenario.steps[0]!
  const secret = JSON.stringify({ password: 'DEMO_ONLY' })
  const messages = lessonMessages({
    ...scenario,
    assistantReply: source === 'assistant' ? secret : 'Done',
    steps: [{ ...step, arguments: { cmd: source === 'arguments' ? secret : 'test' },
      output: source === 'result' ? 'API_KEY="example123"' : 'ok' }],
  })
  expect(messages).toEqual([{ role: 'user', content: scenario.prompt }])
})

it('gives Mem0 the emitted tool evidence and turn status without inventing a successful answer', async () => {
  const transcripts = new Map<string, string[]>()
  await runMem0Arm(id => ({
    async add(messages) { transcripts.set(id, messages.map(m => m.content)) },
    async all() { return '' },
    async search() { return '' },
  }), [])
  expect(transcripts.get('lesson-neg-failed-turn')?.[1]).toContain('EADDRINUSE')
  expect(transcripts.get('lesson-neg-aborted-turn')?.[1]).toContain('working...')
  for (const sc of fidelitySuite.taskLessons) {
    const [prompt, trace] = transcripts.get(sc.id)!
    expect(prompt).toBe(sc.prompt)
    if (sc.id === 'lesson-neg-secret-tool-output') {
      expect(trace).toBeUndefined()
      continue
    }
    expect(trace, sc.id).toBeDefined()
    const record = JSON.parse(trace!)
    expect(record.steps).toEqual(sc.steps)
    expect(record.status).toBe(sc.interrupted ? 'interrupted' : sc.endReason)
    if (sc.endReason === 'error') expect(record.assistantText).toBeUndefined()
    else if (sc.endReason === 'aborted') expect(record.assistantText).toBe('working...')
    else expect(record.assistantText).toBe(sc.assistantReply)
    if (sc.endReason !== 'completed') expect(trace).not.toContain(sc.assistantReply)
  }
})

const cfg: memory.Config = {
  autoExtract: true,
  postTurnLessons: true,
  consolidateEvery: 10,
  consolidationWindow: 20,
  maxEvidence: 16,
  recentTurns: 10,
  role: 'DSH coding assistant',
  modelDirectory: '',
  maxCandidates: 20,
  maxAgeMs: 86400000,
  maxEntries: 96,
  maxInputBytes: 32768,
  maxContextBytes: 16384,
  maxTokens: 1024,
  timeoutMs: 5000,
}

async function mountWorkspace(onStream: (options: GenerateOptions) => AsyncIterable<StreamChunk>) {
  const dir = mkdtempSync(join(tmpdir(), 'mindmem-fidelity-spec-'))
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
  class ScriptedAdapter extends MockAdapter {
    override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
      this.requests.push(options)
      yield* onStream(options)
    }
  }
  const adapter = new ScriptedAdapter([])
  ctx.llm.registerAdapter(['mock'], adapter)
  await ctx.plugin(memory, cfg)
  return {
    ctx, dir, adapter,
    async send(id: string, text: string) {
      const handle = await ctx.agents.create({
        sessionId: SessionId(id),
        agentOptions: { provider: 'mock', model: 'mock' },
        meta: { cwd: dir },
      })
      handle.agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
      await handle.agent.whenIdle()
      const events = handle.agent.session.snapshotEvents()
      return {
        events,
        recalled: events.flatMap(ev => ev.type === 'user/message' && ev.data.source.kind === 'mindmem'
          ? ev.data.content.flatMap(b => b.type === 'text' ? [b.text] : [])
          : []).join('\n'),
      }
    },
  }
}

it('achieves 100% verbatim exactness across multi-turn parameter updates and flags rewrite loss in scorer', async () => {
  const paramResults = []
  for (const sc of fidelitySuite.parameterFidelity) {
    let step = 0
    const env = await mountWorkspace(async function* (options) {
      if (options.purpose !== 'mindmem') { yield* textResponse('OK'); return }
      const raw = options.messages[0]!.content[0]!
      const prompt = raw.type === 'text' ? raw.text : ''
      if (prompt.includes(sc.question)) {
        const activeKeys = [...new Set(sc.turns.map(t => t.key))]
        yield* textResponse(JSON.stringify({ tau: 'Apply current exact flags', S: activeKeys, V: [] }))
        return
      }
      const turn = sc.turns[step++]!
      yield* textResponse(JSON.stringify({
        scope: 'durable', decision: turn.isUpdate ? 'update' : 'store',
        tau: 'No applicable memory',
        S: [],
        V: [],
        remember: { key: turn.key, kind: turn.isUpdate ? 'decision' : 'project', slot: 'project.build_test', cue: turn.cue, quote: turn.text },
      }))
    })
    for (const [i, turn] of sc.turns.entries()) await env.send(`p-${i}`, turn.text)
    const { recalled } = await env.send('ask', sc.question)
    paramResults.push({ id: sc.id, recalledText: recalled, requiredParams: sc.requiredParams, forbiddenSuperseded: sc.forbiddenSuperseded })
  }

  const outcomes = scoreParameterFidelity(paramResults)
  expect(outcomes.every(item => item.passed)).toBe(true)

  const lossy = scoreParameterFidelity([{
    id: 'lossy-summary',
    recalledText: 'Run tests using vitest with sqlite enabled.',
    requiredParams: fidelitySuite.parameterFidelity[0]!.requiredParams,
    forbiddenSuperseded: [],
  }])
  expect(lossy[0]!.passed).toBe(false)
  expect(lossy[0]!.missing).toContain('--experimental-sqlite')
})

it('achieves 100% temporary override isolation and standing-rule recovery', async () => {
  const overrideResults = []
  for (const sc of fidelitySuite.overrideRecovery) {
    const env = await mountWorkspace(async function* (options) {
      if (options.purpose !== 'mindmem') { yield* textResponse('OK'); return }
      const raw = options.messages[0]!.content[0]!
      const prompt = raw.type === 'text' ? raw.text : ''
      if (prompt.includes(sc.question)) {
        yield* textResponse(JSON.stringify({ tau: 'Use standing policy', S: [sc.standingKey], V: [] }))
        return
      }
      if (prompt.includes(sc.standingText)) {
        yield* textResponse(JSON.stringify({
          decision: 'store', scope: 'durable', remember: { key: sc.standingKey, kind: 'project', slot: 'project.conventions', cue: 'standing rule', quote: sc.standingText },
        }))
        return
      }
      yield* textResponse(JSON.stringify({ decision: 'skip', tau: 'No applicable memory', S: [], V: [] }))
    })
    await env.send('standing', sc.standingText)
    await env.send('temp', sc.temporaryText)
    const storedText = (await env.send('list', 'memory list')).recalled
    const { recalled } = await env.send('ask', sc.question)
    overrideResults.push({
      id: sc.id, recalledText: recalled, storedText, requiredParams: sc.requiredParams, forbiddenTemporary: sc.forbiddenTemporary,
    })
  }
  const outcomes = scoreOverrideRecovery(overrideResults)
  expect(outcomes.every(item => item.passed)).toBe(true)
})

it('captures 100% of completed tool-loop debugging lessons and 0% of guarded/failed turns', async () => {
  const lessonResults = []
  for (const sc of fidelitySuite.taskLessons) {
    let toolIdx = 0
    const abortStreamReady = Promise.withResolvers<void>()
    const env = await mountWorkspace(async function* (options) {
      if (options.purpose === 'mindmem') {
        const raw = options.messages[0]!.content[0]!
        const text = raw.type === 'text' ? raw.text : ''
        if (text.includes('toolSteps')) {
          const parsed = JSON.parse(text) as { toolSteps: { seq: number; isError: boolean }[] }
          const seqs = parsed.toolSteps.map(s => s.seq)
          yield* textResponse(JSON.stringify({
            decision: 'store',
            lesson: { key: sc.lessonKey, slot: 'project.pitfalls', cue: sc.id, quote: sc.lessonQuote, evidenceSeqs: seqs.slice(-2) },
          }))
          return
        }
        if (sc.followUpQuestion && text.includes(sc.followUpQuestion)) {
          yield* textResponse(JSON.stringify({ tau: 'Apply captured lesson', S: [sc.lessonKey], V: [] }))
          return
        }
        yield* textResponse(JSON.stringify({ decision: 'skip', tau: 'No applicable memory', S: [], V: [] }))
        return
      }
      const isTaskTurn = options.messages.some(m => m.role === 'user'
        && m.content.some(b => b.type === 'text' && b.text === sc.prompt))
      if (!isTaskTurn) {
        yield* textResponse('OK')
        return
      }
      const executed = options.messages.filter(m => m.role === 'tool').length
      const nextStep = sc.steps[executed]
      if (nextStep) {
        yield* toolCallResponse('call-' + executed, nextStep.name, nextStep.arguments)
        return
      }
      if (sc.endReason === 'error') {
        throw new Error('simulated turn failure')
      }
      if (sc.endReason === 'aborted' || sc.interrupted) {
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: sc.interrupted ? sc.assistantReply : 'working...' }
        abortStreamReady.resolve()
        if (options.signal?.aborted) throw new Error('aborted')
        await new Promise((_resolve, reject) => {
          options.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
        })
        return
      }
      yield* textResponse(sc.assistantReply)
    })
    for (const toolName of new Set(sc.steps.map(s => s.name))) {
      env.ctx.tools.register({
        name: toolName,
        description: toolName,
        parameters: { type: 'object', additionalProperties: true },
        output: { schema: { type: 'string' }, render: (_a: unknown, v: unknown) => [{ type: 'text', text: String(v) }] },
        execute: async () => {
          const cur = sc.steps[toolIdx++]!
          if (cur.isError) throw new HarnessError(cur.output, 'TOOL_ERR')
          return cur.output
        },
      })
    }

    const handle = await env.ctx.agents.create({
      sessionId: SessionId(sc.id), agentOptions: { provider: 'mock', model: 'mock' }, meta: { cwd: env.dir },
    })
    handle.agent.followup(createUserMessage({ content: [{ type: 'text', text: sc.prompt }], source: { kind: 'user' } }))
    if (sc.endReason === 'aborted' || sc.interrupted) {
      await abortStreamReady.promise
      handle.agent.cancel({ kind: 'user' })
    }
    await handle.agent.whenIdle()
    if (sc.expectCapture) {
      await expect.poll(async () =>
        (await env.send('chk-' + Math.random().toString(36).slice(2), 'memory list')).recalled,
      ).toContain(sc.lessonQuote)
    } else {
      await new Promise(resolve => setTimeout(resolve, 40))
    }
    const stored = (await env.send('list-final', 'memory list')).recalled
    const captured = stored.includes(sc.lessonQuote)
    const recalledText = sc.followUpQuestion && sc.expectCapture
      ? (await env.send('ask', sc.followUpQuestion)).recalled
      : ''
    lessonResults.push({ id: sc.id, expectCapture: sc.expectCapture, captured, recalledText, requiredTerms: sc.requiredTerms ?? [] })
  }

  const { positive, negative } = scoreTaskLessons(lessonResults)
  expect(positive.filter(item => !item.passed)).toEqual([])
  expect(negative.filter(item => !item.passed)).toEqual([])
}, 15000)

it('detects 100% of edited or deleted workspace files in staleFiles and formats Markdown report', async () => {
  const stalenessResults = []
  for (const sc of fidelitySuite.staleness) {
    const env = await mountWorkspace(async function* (options) {
      if (options.purpose === 'mindmem') {
        const raw = options.messages[0]!.content[0]!
        const text = raw.type === 'text' ? raw.text : ''
        if (text.includes('toolSteps')) {
          const parsed = JSON.parse(text) as { toolSteps: { seq: number }[] }
          yield* textResponse(JSON.stringify({
            decision: 'store',
            lesson: {
              key: sc.lessonKey, slot: 'project.pitfalls', cue: sc.id, quote: sc.lessonQuote,
              evidenceSeqs: parsed.toolSteps.map(s => s.seq), filePaths: [sc.filePath],
            },
          }))
          return
        }
        yield* textResponse(JSON.stringify({ decision: 'skip', tau: 'No applicable memory', S: [], V: [] }))
        return
      }
      const isTaskTurn = options.messages.some(m => m.role === 'user'
        && m.content.some(b => b.type === 'text' && b.text === sc.prompt))
      if (!isTaskTurn) {
        yield* textResponse('OK')
        return
      }
      const executed = options.messages.filter(m => m.role === 'tool').length
      if (executed === 0) {
        yield* toolCallResponse('s0', sc.toolCall.name, sc.toolCall.arguments)
        return
      }
      yield* textResponse(sc.assistantReply)
    })
    env.ctx.tools.register({
      name: sc.toolCall.name,
      description: sc.toolCall.name,
      parameters: { type: 'object', additionalProperties: true },
      output: { schema: { type: 'string' }, render: (_a: unknown, v: unknown) => [{ type: 'text', text: String(v) }] },
      execute: async () => sc.toolCall.output,
    })
    const targetFile = join(env.dir, sc.filePath)
    mkdirSync(dirname(targetFile), { recursive: true })
    writeFileSync(targetFile, sc.initialContent)
    await env.send('setup', sc.prompt)
    await expect.poll(async () =>
      (await env.send('pre-' + Math.random().toString(36).slice(2), 'memory list')).recalled,
    ).toContain(sc.lessonQuote)
    if (sc.mutation.kind === 'edit') writeFileSync(targetFile, sc.mutation.nextContent)
    else unlinkSync(targetFile)
    const listed = (await env.send('post', 'memory list')).recalled
    const detectedStalePaths = listed.split('\n').slice(1).flatMap((line) => {
      try { return (JSON.parse(line).staleFiles as string[] | undefined) ?? [] } catch { return [] }
    })
    stalenessResults.push({ id: sc.id, expectedPath: sc.filePath, detectedStalePaths })
  }

  expect(scoreStaleness(stalenessResults).every(item => item.passed)).toBe(true)
  const summary = summarizeFidelity({
    paramResults: [],
    overrideResults: [],
    lessonResults: [],
    stalenessResults,
  })
  expect(summary.stalenessDetectionRate).toBe(1)
  expect(formatFidelityMarkdown([{ name: 'MindMem', summary }])).toContain('100.0%')
}, 15000)

it('distinguishes an unmeasured stale-file capability from zero detections', () => {
  const summary = summarizeFidelity({ paramResults: [], overrideResults: [], lessonResults: [], stalenessResults: [] })
  expect(summary.stalenessDetectionRate).toBeNull()
  expect(formatFidelityMarkdown([{ name: 'no file adapter', summary }])).toContain('N/A')
})
