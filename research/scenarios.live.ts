/** Real selector and answer calls in an isolated DSH agent loop or against one native hook process. */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { it } from 'vitest'
import { z } from 'zod'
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
import { model, openGateway, type Cost, type Message } from './live-gateway.ts'
import { panel, pilot, scenario, score, variants, type Host, type Outcome, type Scenario, type Variant } from './scenarios.ts'

type Gateway = ReturnType<typeof openGateway>
type RecordRow = Outcome & { costs: Cost[]; elapsed: number; sharedControl?: string }

const config = {
  modelDirectory: '', consolidateEvery: 10, consolidationWindow: 20, maxEvidence: 16, recentTurns: 10,
  role: 'DSH coding assistant', maxCandidates: 20, simpleCandidates: 6, simpleMaxTokens: 1024,
  maxAgeMs: 7776000000, maxEntries: 96, maxInputBytes: 262144, maxContextBytes: 16384, maxTokens: 4096, timeoutMs: 30000,
}
const label = (out: Outcome) => [out.host, out.id, out.variant].join('/')

const searchResult = z.strictObject({
  id: z.string(), variant: z.enum(variants), ms: z.number().nonnegative(),
  records: z.array(z.strictObject({ key: z.string(), quote: z.string(), score: z.number() })).max(20),
})

async function dsh(gateway: Gateway, row: Scenario, out: RecordRow, home: string, retrieved?: z.infer<typeof searchResult>) {
  const ctx = new Context()
  const { setup, prompt, distractor } = scenario(row, out.variant)
  const project = join(home, 'alpha')
  const queryRoot = out.variant === 'cross' ? join(home, 'beta') : project
  let live = false
  let failure: unknown
  class Transport extends MockAdapter {
    override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
      if (!live) {
        assert.notEqual(options.purpose, 'mindmem')
        yield* textResponse('OK')
        return
      }
      try {
        const stage = options.purpose === 'mindmem' ? 'select' : 'answer'
        const messages: Message[] = []
        if (options.system) messages.push({ role: 'system', content: options.system })
        for (const message of options.messages) {
          assert(message.source)
          // Host-specific directory and environment metadata are outside the synthetic experiment.
          if (String(message.source.kind) === 'runtime-context') continue
          const content = message.content.map(block => {
            assert.equal(block.type, 'text')
            return block.text
          }).join('\n')
          if (message.role === 'system') {
            assert.equal(message.source.kind, 'system-prompt')
            messages.push({ role: 'system', content })
            continue
          }
          assert(message.source.kind === 'mindmem' || message.source.kind === 'user')
          if (message.source.kind === 'user') assert.equal(content, prompt)
          else if (stage === 'select') out.selector = content
          else out.injected += content
          messages.push({ role: 'user', content })
        }
        assert(!JSON.stringify(messages).includes(JSON.stringify(home).slice(1, -1)))
        if (retrieved) assert.equal(stage, 'answer')
        if (stage === 'answer' && !retrieved && out.variant !== 'disabled' && out.variant !== 'temporary') assert(out.selected, 'Selector did not return')
        if (stage === 'select') assert(messages.some(m => m.role === 'system' && m.content.includes('evidence for each link')))
        const result = await gateway.send(label(out), stage, messages, stage === 'select' ? options.maxTokens! : 512, options.signal)
        out.costs.push(result.cost)
        if (stage === 'select') out.selected = result.content
        else out.answer = result.content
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
    if (retrieved) {
      const commands = [...setup, distractor]
      const records = retrieved.records.map(({ key, quote }) => {
        const index = commands.indexOf('set ' + key + ' ' + quote)
        assert(index >= 0, 'Only predeclared synthetic text may reach the reader')
        return { kind: 'project' as const, key, quote, cue: quote, session: 'example-' + (index + 1), seq: 6,
          time: Date.now() - commands.length + index, start: 0, length: quote.length }
      })
      out.selected = JSON.stringify(retrieved.records)
      if (out.variant === 'disabled') assert(!records.length)
      const text = memory.render(records, config.maxContextBytes)
      if (text) ctx.on('agent/pre-step', async (_event, next) => {
        const decision = await next()
        if (decision.kind === 'reject') return decision
        const evidence = createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'mindmem', form: 'recall' } })
        return { ...decision, messages: decision.messages.concat(evidence) }
      }, { prepend: true })
    } else if (out.variant !== 'disabled') await ctx.plugin(memory, config)
    let seq = 0
    async function send(text: string, cwd: string) {
      const handle = await ctx.agents.create({ sessionId: SessionId('example-' + ++seq), agentOptions: { provider: 'synthetic', model }, meta: { cwd } })
      handle.agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
      await handle.agent.whenIdle()
      if (failure) throw failure
      const events = handle.agent.session.snapshotEvents()
      const end = events.at(-1)
      assert(end?.type === 'turn/end' && end.data.reason.kind === 'completed')
      const evidence = events.flatMap(event => event.type === 'user/message' && event.data.source.kind === 'mindmem'
        ? event.data.content.flatMap(block => block.type === 'text' ? [block.text] : []) : []).join('')
      if (live) assert.equal(evidence, out.injected)
      else assert.match(evidence, text.startsWith('memory forget') ? /memory removed/u : /scheduled for storage/u)
    }
    if (!retrieved && out.variant !== 'disabled') {
      for (const command of setup) await send('memory ' + command, project)
      await send('memory ' + distractor, queryRoot)
    }
    live = true
    const start = performance.now()
    await send(prompt, queryRoot)
    out.elapsed = Math.round(performance.now() - start + (retrieved?.ms ?? 0))
    assert(out.answer && (out.variant === 'disabled' || out.variant === 'temporary' || out.selected))
  } finally { await ctx.fiber.dispose() }
}

async function native(gateway: Gateway, row: Scenario, out: RecordRow, home: string) {
  const { setup, prompt, distractor } = scenario(row, out.variant)
  const cursor = out.host === 'cursor'
  const root = join(home, 'alpha')
  const cwd = out.variant === 'cross' ? join(home, 'beta') : root
  let seq = 0
  function run(project: string, text?: string) {
    const event = cursor ? (text ? 'beforeSubmitPrompt' : 'sessionStart') : 'UserPromptSubmit'
    const input = { session_id: 'example-' + ++seq, hook_event_name: event, prompt: text, cwd: project, workspace_roots: [project] }
    const proc = spawnSync(process.execPath, [resolve('plugins/mindmem/hook.ts'), out.host], {
      env: { HOME: home, USERPROFILE: home, SystemRoot: process.env.SystemRoot, PATH: process.env.PATH },
      input: JSON.stringify(input), encoding: 'utf8', windowsHide: true, timeout: 10000,
    })
    assert.equal(proc.status, 0)
    const response = JSON.parse(proc.stdout)
    if (text?.startsWith('mindmem ')) assert.match(response.reason ?? response.user_message, text.includes(' forget ') ? /^Removed /u : /^Saved /u)
    return response.additional_context ?? response.hookSpecificOutput?.additionalContext ?? ''
  }
  if (out.variant !== 'disabled') {
    for (const command of setup) run(root, 'mindmem ' + command)
    run(cwd, 'mindmem ' + distractor)
  }
  const start = performance.now()
  if (out.variant !== 'disabled') out.injected = run(cwd, cursor ? undefined : prompt)
  const messages: Message[] = [{ role: 'user', content: prompt }]
  if (out.injected) messages.push({ role: 'user', content: out.injected })
  const result = await gateway.send(label(out), 'answer', messages, 512)
  out.elapsed = Math.round(performance.now() - start)
  out.costs.push(result.cost)
  out.answer = result.content
}

it('runs the predeclared synthetic comparisons only with explicit opt-in', async () => {
  const dir = process.env.MINDMEM_RUN_DIR
  const mode = process.env.MINDMEM_RUN
  assert(dir && ['pilot', 'dsh', 'hooks', 'retest', 'repair', 'mem0'].includes(mode ?? ''))
  const comparison = mode === 'mem0'
  const inputs = comparison ? z.array(searchResult).length(panel.length * variants.length)
    .parse(JSON.parse(readFileSync(join(dir, 'mem0-input.json'), 'utf8'))) : []
  const file = join(dir, (mode === 'retest' || mode === 'repair' || comparison ? mode : 'observations') + '.jsonl')
  const done = new Map<string, RecordRow>()
  if (existsSync(file)) for (const line of readFileSync(file, 'utf8').trim().split('\n').filter(Boolean)) {
    const row = JSON.parse(line) as RecordRow
    done.set(label(row), row)
  }
  const gateway = comparison ? openGateway(join(dir, 'mem0-budget.sqlite'), 115) : openGateway(join(dir, 'budget.sqlite'))
  const hosts: Host[] = mode === 'hooks' ? ['claude', 'codex', 'cursor'] : ['dsh']
  const cases = mode === 'pilot' ? [pilot] : mode === 'hooks' ? [panel[0]!, panel[8]!, panel[9]!] : panel
  async function run(host: Host, row: Scenario, variant: Variant) {
    const out: RecordRow = { host, id: row.id, variant, answer: '', selector: '', injected: '', selected: '', costs: [], elapsed: 0 }
    if (done.has(label(out))) return
    const home = mkdtempSync(join(tmpdir(), 'mindmem-v3-'))
    try {
      for (const dir of ['alpha', 'beta']) mkdirSync(join(home, dir))
      // Without hooks all three clients send exactly one identical synthetic user message.
      const shared = host !== 'dsh' && variant === 'disabled' ? done.get('claude/' + row.id + '/disabled') : undefined
      if (shared) {
        out.sharedControl = label(shared)
        out.answer = shared.answer
      } else if (comparison) {
        const result = inputs.find(item => item.id === row.id && item.variant === variant)
        assert(result)
        await dsh(gateway, row, out, home, result)
      } else await (host === 'dsh' ? dsh : native)(gateway, row, out, home)
      done.set(label(out), out)
      appendFileSync(file, JSON.stringify(out) + '\n')
      const result = score(row, out)
      console.log(label(out), result.positive ? result.applied : !result.wrong, out.elapsed)
    } finally { rmSync(home, { recursive: true, force: true }) }
  }
  try {
    for (const host of hosts) for (const row of cases) {
      for (const variant of variants) {
        if (mode === 'retest' && variant !== 'temporary') continue
        if (mode === 'repair' && !['handoff/corrected', 'release/cross'].includes(row.id + '/' + variant)) continue
        await run(host, row, variant)
      }
    }
  } finally { gateway.close() }
})
