/** Automatic extraction with a scripted acknowledgement and a fresh DSH session for verification. */
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Commands from '@deepseek-ai/dsh-commands'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { createUserMessage, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import Query from '@deepseek-ai/dsh-session-query-sqlite'
import Storage from '@deepseek-ai/dsh-storage'
import * as sqlite from '@deepseek-ai/dsh-storage-sqlite/src/index.ts'
import * as domains from '@deepseek-ai/dsh-storage-domain'
import * as memory from '../src/index.ts'
import { MockAdapter, textResponse } from '../tests/fixtures/mock-adapter.ts'
import { model, type Cost } from './live-gateway.ts'
import { start } from './automatic.ts'

it('observes verified project quotes across sessions', async () => {
  const projectStatements = process.env.MINDMEM_PROJECT_STATEMENTS === 'yes'
  const teamStatements = process.env.MINDMEM_TEAM_STATEMENTS === 'yes'
  const workflowStatements = process.env.MINDMEM_WORKFLOW_STATEMENTS === 'yes'
  assert(!workflowStatements || teamStatements)
  assert(!teamStatements || projectStatements)
  const { gateway, record, turns } = start(teamStatements ? 'team' : projectStatements ? 'statements' : 'mindmem')
  const home = mkdtempSync(join(tmpdir(), 'mindmem-auto-'))
  try {
    for (const row of turns) {
      const [, id, text] = row
      const costs: Cost[] = []
      const ctx = new Context()
      let failure: unknown
      class Transport extends MockAdapter {
        override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
          if (options.purpose !== 'mindmem') return yield* textResponse('OK')
          try {
            assert(options.system && options.messages.length === 1 && !costs.length)
            const message = options.messages[0]!
            const block = message.content[0]!
            assert(message.source?.kind === 'mindmem' && block.type === 'text' && message.content.length === 1)
            assert(block.text.includes(text) && !block.text.includes(home))
            const result = await gateway.send(id, 'select', [
              { role: 'system', content: options.system }, { role: 'user', content: block.text },
            ], 1024, options.signal)
            costs.push(result.cost)
            yield* textResponse(result.content)
          } catch (error) {
            failure = error
            throw error
          }
        }
      }
      try {
        await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
        await ctx.plugin(AgentLoop, {})
        await ctx.plugin(Commands)
        await ctx.plugin(Query, { path: ':memory:', openAt: 'never' })
        await ctx.plugin(Storage)
        await ctx.plugin(sqlite, { path: ':memory:' })
        await ctx.plugin(domains, { backend: 'sqlite' })
        ctx.llm.registerAdapter(['synthetic'], new Transport([]))
        await ctx.plugin(memory, {
          workflowStatements, teamStatements, projectStatements, modelDirectory: '', consolidateEvery: 10, consolidationWindow: 20, maxEvidence: 16, recentTurns: 10,
          role: 'DSH coding assistant', maxCandidates: 20, directReadLimit: 6, simpleCandidates: 6, simpleMaxTokens: 1024,
          maxAgeMs: 7776000000, maxEntries: 96, maxInputBytes: 262144, maxContextBytes: 16384, maxTokens: 1024, timeoutMs: 60000,
        })
        async function send(session: string, content: string) {
          const { agent } = await ctx.agents.create({
            sessionId: SessionId(session), agentOptions: { provider: 'synthetic', model }, meta: { cwd: home },
          })
          agent.followup(createUserMessage({ content: [{ type: 'text', text: content }], source: { kind: 'user' } }))
          await agent.whenIdle()
          if (failure) throw failure
          const events = agent.session.snapshotEvents()
          const end = events.at(-1)
          assert(end?.type === 'turn/end' && end.data.reason.kind === 'completed')
          return events.flatMap(event => event.type === 'user/message' && event.data.source.kind === 'mindmem'
            ? event.data.content.flatMap(block => block.type === 'text' ? [block.text] : []) : [])
        }
        await send('write', text)
        const [result] = await send('list', 'memory list')
        assert(result && (result.startsWith('DSH memory list result') || result === 'No verified project memories.'))
        const quotes = result.split('\n').slice(1).map(line => String(JSON.parse(line).quote))
        record(row, quotes, costs)
      } finally { await ctx.fiber.dispose() }
    }
  } finally {
    gateway.close()
    rmSync(home, { recursive: true, force: true })
  }
})
