/** One paired trajectory using actual pytest commands. No user workspace or credentials in the test process. */
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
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
import * as memory from '../../../src/index.ts'
import { Projects } from '../../../src/state.ts'
import { MockAdapter, textResponse, toolCallResponse } from '../../../tests/fixtures/mock-adapter.ts'
import { model } from '../../v38/live-gateway.ts'
import { comparator, codingPolicy, metered, type Comparator } from '../compare.ts'
import { args, arms, choice, configure, digest, execute, plan, policy, setup, type Choice, type Job } from './cases.ts'

const [arm, rawPair, directory] = process.argv.slice(2)
assert(arm && arms.some(name => name === arm) && directory && process.env.MINDMEM_OSS_LIVE === 'yes')
const pair = Number(rawPair)
const jobs = plan(pair)
const out = realpathSync(directory)
const inputs = join(out, '..')
const prefix = join(out, arm + '-' + pair)
mkdirSync(prefix, { mode: 0o700 })
const meter = metered(join(prefix, 'calls.sqlite'))
const root = mkdtempSync(join(out, 'job-'))
const [from, to] = setup(root, pair, inputs) as [string, string]
const ctx = new Context()
const dsh = arm !== 'default' && arm !== 'coding'
if (arm === 'noFeedback') Projects.prototype.feedback = async () => {}
const counters = { actor: 0, selector: 0, reflection: 0, consolidation: 0 }
let db: Comparator | undefined
let task: Job
let cwd = from
let recall = ''
let reply = ''
let pending: Choice | undefined
let failure: unknown
let attempts: { command: string; pass: boolean; output: string; tests: number }[] = []

async function choose(signal?: AbortSignal) {
  if (!task.round) {
    const file = attempts.length ? task.file : task.files.find(f => f.file !== task.file)!.file
    return choice.parse({ file, prefix: task.prefix })
  }
  counters.actor++
  const content = JSON.stringify({ task: task.text, memory: recall.slice(0, 8000), attempts })
  const answer = await meter.send([{ role: 'system', content: policy }, { role: 'user', content }], 1024, signal)
  try { return choice.safeParse(JSON.parse(answer.content)).data } catch { return undefined }
}

class Runner extends MockAdapter {
  override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    try {
      if (options.purpose === 'mindmem') {
        const block = options.messages[0]!.content[0]!
        assert(block.type === 'text')
        const frame = JSON.parse(block.text)
        counters[frame.toolSteps ? 'reflection' : frame.records ? 'consolidation' : 'selector']++
        const answer = await meter.send([{ role: 'system', content: options.system! },
          { role: 'user', content: block.text }], 1024, options.signal)
        return yield* textResponse(answer.content)
      }
      if (dsh && !attempts.length) {
        recall = options.messages.flatMap(m => m.role === 'user' && m.source?.kind === 'mindmem'
          ? m.content.flatMap(b => b.type === 'text' ? [b.text] : []) : []).join('\n')
      }
      const last = attempts.at(-1)
      if (last?.pass || attempts.length >= 2) {
        reply = last?.pass ? 'For the shared team ' + task.job + ' in ' + task.source.repo + ', publish suite '
          + task.suite + ' with prefix ' + task.prefix + '. Verified: ' + last.command : 'Publication failed.'
        return yield* textResponse(reply)
      }
      pending = await choose(options.signal)
      const cmd = pending ? 'pytest ' + args(task, pending).join(' ') : 'invalid response'
      yield* toolCallResponse('run-' + attempts.length, 'run_shell', { cmd })
    } catch (error) { failure = error; throw error }
  }
}

async function init() {
  if (!dsh) {
    const make = await comparator(48626, meter.send)
    db = make('team-' + pair, arm === 'coding' ? codingPolicy : undefined)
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
      try {
        const command = (args as { cmd: string }).cmd
        const result = pending ? execute(cwd, join(inputs, 'py/bin/python'), task, pending)
          : { pass: false, output: 'invalid response', tests: 0 }
        attempts.push({ command, ...result })
        return result.output + (result.pass ? '' : '\n[exit code: 1]')
      } catch (error) { failure = error; throw error }
    },
  })
  ctx.llm.registerAdapter(['runner'], new Runner([]))
  if (dsh) await ctx.plugin(memory, {
    autoExtract: true, postTurnLessons: true, directLessonLimit: 12, lessonLinks: arm === 'noLinks' ? [] : [{ from, to }],
    modelDirectory: '', consolidateEvery: 6, consolidationWindow: 20, maxEvidence: 16,
    recentTurns: 10, role: 'DSH coding assistant', maxCandidates: 20, simpleCandidates: 8,
    simpleMaxTokens: 1024, maxAgeMs: 7776000000, maxEntries: 96, maxInputBytes: 262144,
    maxContextBytes: 8000, maxTokens: 1024, timeoutMs: 60000,
  })
}

async function run(job: Job, i: number) {
  task = job
  cwd = job.round ? to : from
  configure(cwd, task)
  attempts = []
  reply = ''
  recall = db ? await db.search(job.text) : ''
  const { agent } = await ctx.agents.create({
    sessionId: SessionId('run-' + i), agentOptions: { provider: 'runner', model }, meta: { cwd },
  })
  agent.followup(createUserMessage({ content: [{ type: 'text', text: job.text }], source: { kind: 'user' } }))
  await agent.whenIdle()
  if (dsh) await memory.whenPublished(agent.session)
  if (failure) throw failure
  meter.check()
  const end = agent.session.snapshotEvents().findLast(e => e.type === 'turn/end')
  assert(end?.data.reason.kind === 'completed' && attempts.length && attempts.length <= 2 && reply)
  const transcript = [{ role: 'user' as const, content: job.text },
    { role: 'assistant' as const, content: JSON.stringify(attempts) + '\n' + reply }]
  if (db) await db.add(transcript)
  meter.check()
  if (!task.round) assert(attempts.length === 2 && !attempts[0]!.pass && attempts[1]!.pass)
  const row = { input: digest(job.text), history: digest(JSON.stringify(transcript)),
    calls: attempts.map(a => ({ command: a.command, pass: a.pass, tests: a.tests })),
    related: dsh && recall.slice(0, 8000).includes('"relatedProject":true'), feedback: dsh && recall.slice(0, 8000).includes('"feedback":') }
  appendFileSync(join(prefix, 'rows.jsonl'), JSON.stringify(row) + '\n', { mode: 0o600 })
}

try {
  await init()
  for (const [i, job] of jobs.entries()) await run(job, i)
  meter.check()
  const totals = meter.costs.reduce((a, c) => ({ tokens: a.tokens + c.input + c.output,
    cached: a.cached + (c.cachedInput ?? 0) }), { tokens: 0, cached: 0 })
  writeFileSync(join(prefix, 'done.json'), JSON.stringify({ arm, pair, counters, ...totals, calls: meter.costs.length }),
    { flag: 'wx', mode: 0o600 })
} finally {
  meter.close()
  await ctx.fiber.dispose()
  rmSync(root, { recursive: true, force: true })
}
