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
import * as sqlite from '@deepseek-ai/dsh-storage-sqlite'
import type {} from '@deepseek-ai/dsh-tools'
import * as memory from '../../src/index.ts'
import { MockAdapter, textResponse, toolCallResponse } from '../../tests/fixtures/mock-adapter.ts'
import { model, type Cost } from '../v38/live-gateway.ts'
import { comparator, codingPolicy, metered, type Send } from './compare.ts'
import { sensitiveEvidence } from '../../src/post-turn.ts'
import {
  fidelitySuite,
  type StalenessScenario,
  type TaskLessonScenario,
} from './scenarios.ts'
import { formatFidelityMarkdown, summarizeFidelity, type FidelitySummary } from './scorer.ts'

/** Both adapters see the same output up to the instant the turn ends. */
function lessonOutcome(scenario: TaskLessonScenario) {
  if (scenario.endReason === 'error') return { status: 'error' } as const
  if (scenario.interrupted) return { status: 'interrupted', assistantText: scenario.assistantReply } as const
  if (scenario.endReason === 'aborted') return { status: 'aborted', assistantText: 'working...' } as const
  return { status: 'completed', assistantText: scenario.assistantReply } as const
}

export async function runMindMemArm(
  sendGateway: Send,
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
    class LiveAdapter extends MockAdapter {
      override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
        if (options.purpose === 'mindmem') {
          const block = options.messages[0]!.content[0]!
          assert(block.type === 'text')
          const result = await sendGateway([
            { role: 'system', content: options.system ?? '' },
            { role: 'user', content: block.text },
          ], 1024, options.signal)
          costs.push(result.cost)
          yield* textResponse(result.content)
          return
        }
        if (pendingToolScenario && 'steps' in pendingToolScenario) {
          const index = options.messages.filter(item => item.role === 'tool').length
          const next = pendingToolScenario.steps[index]
          if (next) {
            yield* toolCallResponse('call-' + index, next.name, next.arguments)
            return
          }
          const outcome = lessonOutcome(pendingToolScenario)
          if (outcome.status === 'error') {
            throw new Error('simulated turn failure')
          }
          if (outcome.status !== 'completed') {
            yield { type: 'block-start', index: 0, blockType: 'text' }
            yield { type: 'text-delta', index: 0, text: outcome.assistantText }
            abortStreamReady?.()
            if (options.signal?.aborted) throw new Error('aborted')
            await new Promise((_resolve, reject) => {
              options.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
            })
            return
          }
          yield* textResponse(outcome.assistantText)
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
      const sendText = async (session: string, text: string) => {
        const { agent } = await ctx.agents.create({
          sessionId: SessionId(session), agentOptions: { provider: 'live', model }, meta: { cwd: home },
        })
        agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
        await agent.whenIdle()
        await memory.whenPublished(agent.session)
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
          sessionId: SessionId('tool-' + scenario.id), agentOptions: { provider: 'live', model }, meta: { cwd: home },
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
        await memory.whenPublished(agent.session)
        pendingToolScenario = undefined
        const list = await listMemory()
        assert(list.includes('No verified') || list.startsWith('DSH memory list result'))
        return !list.includes('No verified')
      }
      const runStaleSetup = async (scenario: StalenessScenario) => {
        const full = join(home, scenario.filePath)
        mkdirSync(dirname(full), { recursive: true })
        writeFileSync(full, scenario.initialContent)
        pendingToolScenario = scenario
        await sendText('stale-setup-' + scenario.id, scenario.prompt)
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

/** A guarded trace contributes only its public task to the comparator. */
export function lessonMessages(sc: TaskLessonScenario) {
  if (sensitiveEvidence(sc.prompt)) throw new Error('Sensitive task prompt in fidelity suite')
  const user = { role: 'user' as const, content: sc.prompt }
  const outcome = lessonOutcome(sc)
  const transcript = JSON.stringify({ steps: sc.steps, ...outcome })
  if (sensitiveEvidence(transcript) || (outcome.assistantText && sensitiveEvidence(outcome.assistantText))
    || sc.steps.some(step => sensitiveEvidence(step.output) || sensitiveEvidence(JSON.stringify(step.arguments)))) return [user]
  return [user, { role: 'assistant' as const, content: transcript }]
}

export async function runMem0Arm(
  make: Awaited<ReturnType<typeof comparator>>, costs: Cost[], custom?: string,
): Promise<FidelitySummary> {
  const start = costs.length
  const paramResults = []
  for (const sc of fidelitySuite.parameterFidelity) {
    const db = make(sc.id, custom)
    for (const turn of sc.turns) await db.add([{ role: 'user', content: turn.text }])
    paramResults.push({ id: sc.id, recalledText: await db.search(sc.question),
      requiredParams: sc.requiredParams, forbiddenSuperseded: sc.forbiddenSuperseded })
  }
  const overrideResults = []
  for (const sc of fidelitySuite.overrideRecovery) {
    const db = make(sc.id, custom)
    for (const content of [sc.standingText, sc.temporaryText]) await db.add([{ role: 'user', content }])
    overrideResults.push({ id: sc.id, recalledText: await db.search(sc.question), storedText: await db.all(),
      requiredParams: sc.requiredParams, forbiddenTemporary: sc.forbiddenTemporary })
  }
  const lessonResults = []
  for (const sc of fidelitySuite.taskLessons) {
    const db = make(sc.id, custom)
    await db.add(lessonMessages(sc))
    lessonResults.push({ id: sc.id, expectCapture: sc.expectCapture, captured: Boolean((await db.all()).trim()),
      recalledText: sc.followUpQuestion ? await db.search(sc.followUpQuestion) : '', requiredTerms: sc.requiredTerms ?? [] })
  }
  const calls = costs.slice(start)
  return summarizeFidelity({ paramResults, overrideResults, lessonResults, stalenessResults: [],
    totalTokens: calls.reduce((n, c) => n + c.input + c.output, 0),
    cachedTokens: calls.reduce((n, c) => n + (c.cachedInput ?? 0), 0) })
}

async function main() {
  assert.equal(process.env.MINDMEM_FIDELITY_LIVE, 'yes')
  const dir = mkdtempSync(join(tmpdir(), 'fidelity-ledger-'))
  const meter = metered(join(dir, 'calls.sqlite'))
  try {
    const make = await comparator(Number(process.env.PORT ?? 48626), meter.send)
    const mindmem = await runMindMemArm(meter.send)
    const mem0Default = await runMem0Arm(make, meter.costs)
    const mem0Custom = await runMem0Arm(make, meter.costs, codingPolicy)
    meter.check()
    console.log(formatFidelityMarkdown([
      { name: 'MindMem', summary: mindmem },
      { name: 'Mem0 OSS (default)', summary: mem0Default },
      { name: 'Mem0 OSS (coding)', summary: mem0Custom },
    ]))
    console.log(JSON.stringify({ mindmem, mem0Default, mem0Custom }, null, 2))
  } finally { meter.close() }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main()
