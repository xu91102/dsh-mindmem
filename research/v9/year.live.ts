import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Commands from '@deepseek-ai/dsh-commands'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import Query from '@deepseek-ai/dsh-session-query-sqlite'
import Storage from '@deepseek-ai/dsh-storage'
import * as sqlite from '@deepseek-ai/dsh-storage-sqlite/src/index.ts'
import * as domains from '@deepseek-ai/dsh-storage-domain'
import * as memory from '../../src/index.ts'
import { MockAdapter, textResponse } from '../../tests/fixtures/mock-adapter.ts'
import { sha } from './tasks.ts'
import { dayMs, simulatedYear } from './year.ts'

it('reads source-verified project memories across sessions with twelve SQLite reopens', async () => {
  const output = process.env.MINDMEM_RUN_DIR
  assert(output)
  const dir = mkdtempSync(join(tmpdir(), 'mindmem-year-'))
  const ctx = new Context()
  const adapter = new MockAdapter(Array.from({ length: 180 }, () => textResponse('OK')))
  let turn = 0
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
    await ctx.plugin(AgentLoop, {})
    await ctx.plugin(Commands)
    await ctx.plugin(Query, { path: ':memory:', openAt: 'never' })
    await ctx.plugin(Storage)
    ctx.llm.registerAdapter(['fixture'], adapter)
    async function send(project: string, content: string) {
      const cwd = join(dir, project)
      mkdirSync(cwd, { recursive: true })
      const { agent } = await ctx.agents.create({
        sessionId: SessionId('year-' + ++turn), agentOptions: { provider: 'fixture', model: 'ack' }, meta: { cwd },
      })
      agent.followup(createUserMessage({ content: [{ type: 'text', text: content }], source: { kind: 'user' } }))
      await agent.whenIdle()
      const events = agent.session.snapshotEvents()
      const end = events.at(-1)
      assert(end?.type === 'turn/end' && end.data.reason.kind === 'completed')
      const texts = events.flatMap(event => event.type === 'user/message' && event.data.source.kind === 'mindmem'
        ? event.data.content.flatMap(block => block.type === 'text' ? [block.text] : []) : [])
      assert.equal(texts.length, 1)
      return texts[0]!
    }
    // Retain the session service for source verification. Reopen only the plugin and its storage.
    const result = await simulatedYear(async () => {
      const backend = await ctx.plugin(sqlite, { path: join(dir, 'project.sqlite') })
      const domain = await ctx.plugin(domains, { backend: 'sqlite' })
      const plugin = await ctx.plugin(memory, {
        modelDirectory: '', consolidateEvery: 10, consolidationWindow: 20, maxEvidence: 16, recentTurns: 10,
        role: 'DSH coding assistant', maxCandidates: 20, maxAgeMs: 365 * dayMs, maxEntries: 96,
        maxInputBytes: 262144, maxContextBytes: 16384, maxTokens: 1024, timeoutMs: 60000,
      })
      return {
        async put(project, key, quote) {
          assert.match(await send(project, 'memory set ' + key + ' ' + quote), /scheduled for storage/u)
        },
        async remove(project, key) {
          assert.match(await send(project, 'memory forget ' + key), /Project memory removed/u)
        },
        async digests(project) {
          const result = await send(project, 'memory list')
          if (result === 'No verified project memories.') return []
          assert.match(result, /^DSH memory list result/u)
          return result.split('\n').slice(1).map(line => sha(JSON.parse(line).quote))
        },
        async close() {
          await plugin.dispose()
          await domain.dispose()
          await backend.dispose()
        },
      }
    }, day => vi.setSystemTime(Date.UTC(2025, 0, 1) + day * dayMs))
    assert.equal(turn, 180)
    assert(!adapter.requests.some(r => r.purpose === 'mindmem'))
    writeFileSync(join(output, 'year-mindmem.json'), JSON.stringify(result) + '\n', { flag: 'wx', mode: 0o600 })
  } finally {
    try { await ctx.fiber.dispose() }
    finally { vi.useRealTimers(); rmSync(dir, { recursive: true, force: true }) }
  }
}, 60000)
