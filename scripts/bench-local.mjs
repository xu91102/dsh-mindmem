/** Offline latency of candidate ranking and local SQLite notes. Use Node 24 with --experimental-transform-types. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { Context } from '@deepseek-ai/cordis'
import Storage from '@deepseek-ai/dsh-storage'
import * as sqlite from '@deepseek-ai/dsh-storage-sqlite'
import * as domains from '@deepseek-ai/dsh-storage-domain'
import { Projects, spec } from '../src/state.ts'
import { prepareRecall } from '../src/retrieval.ts'
import { change, hash, initialize, memory, open } from '../plugins/mindmem/store.ts'
import Commands from '@deepseek-ai/dsh-commands'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import Query from '@deepseek-ai/dsh-session-query-sqlite'
import { MockAdapter, textResponse } from '../tests/fixtures/mock-adapter.ts'
import * as mindmem from '../src/index.ts'

const home = realpathSync(mkdtempSync(join(tmpdir(), 'mindmem-perf-')))
process.env.HOME = process.env.USERPROFILE = home
delete process.env.MINDMEM_AGENT_PROFILE
assert.equal(homedir(), home)
const cwd = process.cwd()
const stamp = Date.now()
const ctx = new Context()
const count = 96
const entries = Array.from({ length: count }, (_, i) => ({
  key: 'task-' + i, session: 'session-' + Math.floor(i / 3), time: stamp - i,
  cue: 'Atlas ' + i + ' release checks for module' + i + ' 打包验证和回滚步骤',
  quote: 'Module' + i + ' in workspace ' + (i % 12) + ' uses pnpm. Before deploying tag release' + i +
    ', run the package tests and verify the generated manifest. ' +
    '发版前请核对变更记录，检查打包产物中的依赖版本，并执行预发布环境的回归测试。' +
    'If the platform-specific test fails, check the pinned runtime and regenerate the lockfile for component' + i + '.',
}))
const query = i => 'How do I verify module' + (i % count) + ' 发布前的检查 ' + i

async function sessionSearch() {
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  await ctx.plugin(AgentLoop, {})
  await ctx.plugin(Commands)
  await ctx.plugin(Query, { path: ':memory:', openAt: 'never' })
  ctx.llm.registerAdapter(['mock'], new MockAdapter(Array.from({ length: 300 }, () => textResponse('OK'))))
  await ctx.plugin(mindmem, { autoExtract: false, consolidateEvery: 10, consolidationWindow: 20,
    maxEvidence: 16, recentTurns: 10, role: 'DSH', modelDirectory: '', maxCandidates: 20, maxAgeMs: 7776000000,
    maxEntries: count, maxInputBytes: 262144, maxContextBytes: 16384, maxTokens: 4096, timeoutMs: 30000 })
  const create = sessionId => ctx.agents.create({ sessionId: SessionId(sessionId),
    agentOptions: { provider: 'mock', model: 'mock' }, meta: { cwd } })
  async function send({ agent }, text) {
    agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
    await agent.whenIdle()
    const events = await agent.session.readEvents()
    assert.equal(events.at(-1)?.data.reason?.kind, 'completed')
    const reply = events.findLast(e => e.type === 'user/message' && e.data.source.kind === 'mindmem')
    return reply?.data.content[0].text
  }
  for (const layout of ['shared', 'separate']) {
    const shared = layout === 'shared' && await create('bench-source')
    for (const { key, quote } of entries) {
      const source = shared || await create('bench-' + key)
      assert.match(await send(source, 'memory set ' + key + ' ' + quote), /scheduled/)
      await mindmem.whenPublished(source.agent.session)
    }
    await measure('DSH-' + layout + '-search', async i => {
      const text = await send(await create('bench-' + layout + '-' + i), 'memory search task ' + (i % count))
      assert.ok(text.includes('Module' + (i % count) + ' in workspace'))
      return text
    }, 24)
  }
}

async function measure(name, operation, samples = 192) {
  const times = []
  const digest = createHash('sha256')
  for (let i = -Math.min(12, samples); i < samples; ++i) {
    const start = performance.now()
    const value = await operation(i + count)
    const elapsed = performance.now() - start
    assert.ok(value.length)
    if (i >= 0) {
      times.push(elapsed)
      const normalized = typeof value === 'string'
        ? value.replace(/"time":\d+/g, '"time":0').replace(/"saved":"[^"]+"/g, '"saved":""')
        : value.map(({ key }) => key)
      digest.update(JSON.stringify(normalized) + '\n')
    }
  }
  times.sort((a, b) => a - b)
  const percentile = p => times[Math.ceil(p * times.length) - 1].toFixed(4)
  console.log(name, samples, percentile(.5), percentile(.95), digest.digest('hex'))
}

try {
  console.log('case samples median_ms p95_ms output_sha256')
  await ctx.plugin(Storage)
  await ctx.plugin(sqlite, { path: ':memory:' })
  await ctx.plugin(domains, { backend: 'sqlite' })
  const projects = new Projects(await ctx.storageDomain.open(spec), count, 90 * 86400000, undefined)
  await measure('DSH-recall', i => projects.candidates(query(i), entries.map(e => ({ ...e })), 20, prepareRecall))
  await measure('DSH-search', i => projects.candidates(query(i), entries.map(e => ({ ...e })), 20))
  await projects.close()
  await sessionSearch()
  const db = open('codex', 'write')
  try {
    db.exec('BEGIN IMMEDIATE')
    initialize(db)
    for (const { key, quote, session, time } of entries) {
      assert.equal(change(db, hash(cwd), session, { action: 'set', key, quote }, time), 'Saved ' + key)
    }
    db.exec('COMMIT')
  } finally { db.close() }
  await measure('SQLite-show', i => memory('codex', cwd, 'new', { action: 'show', key: entries[i % count].key }))
  await measure('SQLite-start', () => memory('codex', cwd, 'new', { action: 'start' }))
  await measure('SQLite-recall', i => memory('codex', cwd, 'new', { action: 'recall', query: query(i) }))
  await measure('Codex-hook', i => JSON.parse(execFileSync(process.execPath, ['plugins/mindmem/hook.mjs', 'codex'], {
    input: JSON.stringify({ cwd, hook_event_name: 'UserPromptSubmit', session_id: 'new', prompt: query(i) }),
    encoding: 'utf8', timeout: 10000,
  })).hookSpecificOutput.additionalContext, 24)
} finally {
  try { await ctx.fiber.dispose() } finally { rmSync(home, { recursive: true, force: true }) }
}
