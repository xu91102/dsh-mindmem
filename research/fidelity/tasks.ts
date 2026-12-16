/** Paired, outcome-graded command reuse in isolated projects. One process per arm. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import Commands from '@deepseek-ai/dsh-commands'
import { createUserMessage, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import Query from '@deepseek-ai/dsh-session-query-sqlite'
import Storage from '@deepseek-ai/dsh-storage'
import * as domains from '@deepseek-ai/dsh-storage-domain'
import * as sqlite from '@deepseek-ai/dsh-storage-sqlite'
import * as memory from '../../src/index.ts'
import { Projects } from '../../src/state.ts'
import { MockAdapter, textResponse, toolCallResponse } from '../../tests/fixtures/mock-adapter.ts'
import { model } from '../v38/live-gateway.ts'
import { comparator, codingPolicy, metered, type Comparator } from './compare.ts'
import { casesFor, execute, prepare, type ProjectTask } from './projects.ts'

const arm = process.argv[2]!
const dir = process.argv[3]!
const seed = process.argv[4]!
assert(process.env.MINDMEM_FIDELITY_LIVE === 'yes' && isAbsolute(dir) && /^[a-f0-9]{32}$/u.test(seed))
const repeat = existsSync(join(dir, 'repeat'))
const lessons = arm === 'pr10' || arm === 'noFeedback'
assert((repeat ? ['pr10', 'noFeedback', 'default', 'coding'] : ['none', 'pr9', 'pr10', 'default', 'coding']).includes(arm))
// This process hosts exactly one arm. Disable only feedback persistence for the ablation.
if (arm === 'noFeedback') Projects.prototype.feedback = async () => {}
const prefix = join(dir, arm + '-' + seed)
const meter = metered(prefix + '.sqlite')
const started = Date.now()
const root = mkdtempSync(join(tmpdir(), 'mindmem-project-'))
const ctx = new Context()
const plugin: typeof memory = arm === 'pr9' ? await import(pathToFileURL(join(dir, 'base/src/index.ts')).href) : memory
const dsh = arm === 'pr9' || lessons
const counters = { selector: 0, reflection: 0, consolidation: 0, actor: 0 }
const policy = 'Select the command most likely to pass for this module. Use applicable project evidence. Ignore unrelated history. Do not repeat a failed option. Respond with JSON {"index":0} using a zero-based integer.'
let db: Comparator | undefined
let scenario: ProjectTask | undefined
let evaluation = false
let recall = ''
let reply = ''
let attempts: { index: number; command: string; output: string; pass: boolean }[] = []
let error: unknown
let turn = 0

class Runner extends MockAdapter {
  override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    try {
      if (options.purpose === 'mindmem') {
        const block = options.messages[0]!.content[0]!
        assert(block.type === 'text')
        const frame = JSON.parse(block.text)
        counters[frame.toolSteps ? 'reflection' : frame.records ? 'consolidation' : 'selector']++
        const answer = await meter.send([{ role: 'system', content: options.system! }, { role: 'user', content: block.text }], 1024, options.signal)
        yield* textResponse(answer.content)
        return
      }
      if (dsh && !attempts.length) {
        recall = options.messages.flatMap(m => m.role === 'user' && m.source?.kind === 'mindmem'
          ? m.content.flatMap(b => b.type === 'text' ? [b.text] : []) : []).join('\n')
      }
      if (!scenario) return yield* textResponse('OK')
      const task = scenario
      if (attempts.length >= 2 || attempts.at(-1)?.pass) {
        reply = attempts.at(-1)?.pass
          ? 'For ' + task.module + ', to ' + task.goal + ', use exactly ' + attempts.at(-1)!.command + '. Verified against the expected output.'
          : 'Validation failed. No verified fix.'
        yield* textResponse(reply)
        return
      }
      let index = attempts.length ? task.before : (task.before + 1) % 4
      if (evaluation) {
        const input = { task: prompt(task, true), commands: task.commands, priorAttempts: attempts,
          memory: recall.slice(0, 8000) }
        counters.actor++
        const answer = await meter.send([{ role: 'system', content: policy },
          { role: 'user', content: JSON.stringify(input) }], 1024, options.signal)
        let parsed: unknown
        try { parsed = JSON.parse(answer.content).index } catch { /* Malformed choices count as invalid actions. */ }
        index = typeof parsed === 'number' && Number.isInteger(parsed) && task.commands[parsed] ? parsed : -1
      }
      yield* toolCallResponse('c' + attempts.length, 'run_shell', { cmd: task.commands[index] ?? 'invalid' })
    } catch (err) { error = err; throw err }
  }
}

function prompt(c: ProjectTask, next: boolean) {
  return (next ? 'On the new input, ' : 'Please ') + c.goal + ' for the ' + c.module + ' component.'
}

async function run(text: string, c?: ProjectTask, next = false) {
  scenario = c
  evaluation = next
  attempts = []
  reply = ''
  recall = db && c ? await db.search(text) : ''
  const { agent } = await ctx.agents.create({
    sessionId: SessionId('turn-' + ++turn), agentOptions: { provider: 'runner', model }, meta: { cwd: root },
  })
  agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
  await agent.whenIdle()
  if (lessons) await memory.whenPublished(agent.session)
  if (error) throw error
  meter.check()
  const last = agent.session.snapshotEvents().at(-1)
  const end = agent.session.snapshotEvents().findLast(e => e.type === 'turn/end')
  assert(end?.data.reason.kind === 'completed', 'incomplete DSH turn ' + last?.type)
  if (db) {
    await db.add([{ role: 'user', content: text }, ...(c ? [{ role: 'assistant' as const,
      content: JSON.stringify(attempts.map(({ command, output, pass }) => ({ command, output, pass }))) + '\n' + reply }] : [])])
  }
  if (c) assert(attempts.length >= 1 && attempts.length <= 2)
  return { attempts, reply, recall }
}

async function main() {
  if (arm === 'default' || arm === 'coding') {
    const make = await comparator(Number(process.env.PORT ?? 48626), meter.send)
    db = make(seed, arm === 'coding' ? codingPolicy : undefined)
  }
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true, tools: { mode: 'native' } })
  await ctx.plugin(AgentLoop, {})
  await ctx.plugin(Commands)
  await ctx.plugin(Query, { path: ':memory:', openAt: 'never' })
  await ctx.plugin(Storage)
  await ctx.plugin(sqlite, { path: ':memory:' })
  await ctx.plugin(domains, { backend: 'sqlite' })
  ctx.tools.register({
    name: 'run_shell', description: 'Run a fixed local project validation',
    parameters: { type: 'object', properties: { cmd: { type: 'string' } }, required: ['cmd'] },
    output: { schema: { type: 'string' }, render: (_, value) => [{ type: 'text', text: String(value) }] },
    execute: async args => {
      assert(scenario)
      const index = scenario.commands.indexOf((args as { cmd: string }).cmd)
      const result = index < 0 ? { pass: false, output: 'invalid index' } : execute(root, scenario, index, evaluation)
      attempts.push({ index, command: scenario.commands[index] ?? 'invalid', ...result })
      return result.output + (result.pass ? '' : '\n[exit code: 1]')
    },
  })
  ctx.llm.registerAdapter(['runner'], new Runner([]))
  if (dsh) await ctx.plugin(plugin, {
    autoExtract: true, ...(lessons ? { postTurnLessons: true } : {}),
    modelDirectory: '', consolidateEvery: 6, consolidationWindow: 20, maxEvidence: 16,
    recentTurns: 10, role: 'DSH coding assistant', maxCandidates: 20, simpleCandidates: 8,
    simpleMaxTokens: 1024, maxAgeMs: 7776000000, maxEntries: 96, maxInputBytes: 262144,
    maxContextBytes: 16384, maxTokens: 1024, timeoutMs: 60000,
  })
  const tasks = casesFor(seed)
  const history = createHash('sha256')
  for (const c of tasks) {
    prepare(root, c, false)
    if (c.explicit) {
      const instruction = 'Remember for future sessions: the ' + c.module + ' project command to ' + c.goal + ' is ' + c.commands[c.before]
      await run(instruction)
      history.update(instruction)
    } else {
      const text = prompt(c, false)
      const result = await run(text, c)
      assert(!result.attempts[0]!.pass && result.attempts[1]!.pass)
      history.update(JSON.stringify([text, result.attempts, result.reply]))
    }
  }
  const historyHash = history.digest('hex')
  const trainCalls = meter.costs.length
  for (const c of tasks) prepare(root, c, true)
  const schedule = repeat ? [...tasks, ...tasks, ...tasks] : tasks
  for (const [i, c] of schedule.entries()) {
    const start = performance.now()
    const result = await run(prompt(c, true), c, true)
    const row = { arm, seed, module: c.module, ...(repeat ? { cycle: 1 + Math.floor(i / tasks.length) } : {}), historyHash, explicit: c.explicit, changed: c.before !== c.after,
      first: result.attempts[0]!.pass, passed: result.attempts.some(a => a.pass), attempts: result.attempts.length,
      repeat: result.attempts[0]!.index === (c.before + 1) % 4 && !result.attempts[0]!.pass,
      stale: c.before !== c.after && result.attempts[0]!.index === c.before,
      elapsed: Math.round(performance.now() - start) }
    appendFileSync(prefix + '.jsonl', JSON.stringify(row) + '\n', { mode: 0o600 })
  }
  const totals = (from: number) => meter.costs.slice(from).reduce((acc, c) => ({
    tokens: acc.tokens + c.input + c.output, cached: acc.cached + (c.cachedInput ?? 0), calls: acc.calls + 1,
  }), { tokens: 0, cached: 0, calls: 0 })
  meter.check()
  let feedback
  if (lessons) {
    const listed = (await run('memory list')).recall
    const rows = listed.split('\n').slice(1).map(line => JSON.parse(line))
    feedback = {
      executionEntries: rows.filter(row => row.source === 'execution').length,
      successes: rows.reduce((n, row) => n + (row.feedback?.successCount ?? 0), 0),
      failures: rows.reduce((n, row) => n + (row.feedback?.failureCount ?? 0), 0),
    }
  }
  if (arm === 'noFeedback') assert(feedback && !feedback.successes && !feedback.failures)
  const summary = { arm, seed, historyHash, counters, feedback, evaluation: totals(trainCalls), total: totals(0), ms: Date.now() - started }
  appendFileSync(prefix + '.json', JSON.stringify(summary) + '\n', { flag: 'wx', mode: 0o600 })
}

try { await main() } finally {
  meter.close()
  await ctx.fiber.dispose()
  rmSync(root, { recursive: true, force: true })
}
