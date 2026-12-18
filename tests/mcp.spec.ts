import { afterEach, expect, it, onTestFinished } from 'vitest'
import { execFile, spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

class McpClient {
  private buffer = ''
  private nextId = 1
  private pending = new Map<number, (msg: Record<string, unknown>) => void>()
  readonly child

  constructor(home: string, extraEnv: Record<string, string> = {}, args: string[] = []) {
    this.child = spawn(process.execPath, [resolve('plugins/mindmem/mindmem'), 'mcp', ...args], {
      cwd: home,
      env: { HOME: home, USERPROFILE: home, PATH: process.env.PATH, ...extraEnv },
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    this.child.stdout.setEncoding('utf8')
    this.child.stdout.on('data', chunk => {
      this.buffer += chunk
      let idx: number
      while ((idx = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, idx).trim()
        this.buffer = this.buffer.slice(idx + 1)
        if (!line) continue
        const msg = JSON.parse(line) as Record<string, unknown>
        if (typeof msg.id === 'number') {
          const resolveFn = this.pending.get(msg.id)
          if (resolveFn) {
            this.pending.delete(msg.id)
            resolveFn(msg)
          }
        }
      }
    })
  }

  request(method: string, params: Record<string, unknown> = {}) {
    const id = this.nextId++
    return new Promise<Record<string, unknown>>((resolveFn, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`MCP timeout for ${method}`))
      }, 8000)
      this.pending.set(id, msg => {
        clearTimeout(timer)
        resolveFn(msg)
      })
      this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  }

  notify(method: string, params: Record<string, unknown> = {}) {
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n')
  }

  async close() {
    this.child.stdin.end()
    await new Promise<void>(ok => this.child.once('close', () => ok()))
  }
}

const clients: McpClient[] = []
afterEach(async () => {
  while (clients.length) await clients.pop()!.close().catch(() => {})
})

it('serves zero-dependency JSON-RPC tools over stdio with staleness detection and secret screening', async () => {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'mindmem-mcp-')))
  const cwd = join(home, 'workspace')
  mkdirSync(cwd)
  const pkg = join(cwd, 'package.json')
  writeFileSync(pkg, JSON.stringify({ name: 'mcp-app', scripts: { test: 'vitest run' } }))
  onTestFinished(() => rmSync(home, { recursive: true, force: true }))

  const mcp = new McpClient(home)
  clients.push(mcp)

  const initRes = await mcp.request('initialize', { protocolVersion: '2025-03-26', clientInfo: { name: 'cursor', version: '1.0' } })
  expect(initRes.result).toMatchObject({
    protocolVersion: '2025-03-26',
    serverInfo: { name: 'mindmem' },
    capabilities: { tools: {} },
  })
  mcp.notify('notifications/initialized')
  expect((await mcp.request('ping')).result).toEqual({})

  const listTools = await mcp.request('tools/list')
  const toolNames = ((listTools.result as { tools: { name: string }[] }).tools).map(t => t.name)
  expect(toolNames).toEqual([
    'mindmem_recall', 'mindmem_remember', 'mindmem_forget', 'mindmem_list', 'mindmem_show', 'mindmem_status', 'mindmem_learn',
  ])

  const saved = await mcp.request('tools/call', {
    name: 'mindmem_remember',
    arguments: { cwd, key: 'release', quote: 'Run pnpm verify before release', pin: true },
  })
  expect(saved.result).toMatchObject({ content: [{ type: 'text', text: 'Saved release (pinned)' }] })

  const secretRejected = await mcp.request('tools/call', {
    name: 'mindmem_remember',
    arguments: { cwd, key: 'token', quote: 'OPENAI_API_KEY=sk-1234567890abcdef123456' },
  })
  expect(secretRejected.result).toMatchObject({ isError: true })

  const badCwd = await mcp.request('tools/call', {
    name: 'mindmem_recall',
    arguments: { cwd: 'relative/path', query: 'release' },
  })
  expect(badCwd.result).toMatchObject({ isError: true })

  const recalledFresh = await mcp.request('tools/call', {
    name: 'mindmem_recall',
    arguments: { cwd, query: 'How do we verify release?' },
  })
  const freshText = (recalledFresh.result as { content: { text: string }[] }).content[0]!.text
  expect(freshText).toContain('Run pnpm verify before release')
  expect(freshText).not.toContain('staleFiles')

  writeFileSync(pkg, JSON.stringify({ name: 'mcp-app', scripts: { test: 'node --test' } }))
  const recalledStale = await mcp.request('tools/call', {
    name: 'mindmem_recall',
    arguments: { cwd, query: 'release' },
  })
  const staleText = (recalledStale.result as { content: { text: string }[] }).content[0]!.text
  expect(staleText).toContain('"staleFiles":["package.json"]')

  const statusRes = await mcp.request('tools/call', { name: 'mindmem_status', arguments: { cwd } })
  expect((statusRes.result as { content: { text: string }[] }).content[0]!.text).toContain('1 note')

  const forgotten = await mcp.request('tools/call', { name: 'mindmem_forget', arguments: { cwd, key: 'release' } })
  expect((forgotten.result as { content: { text: string }[] }).content[0]!.text).toContain('Removed release')

  // UTF-8 multibyte character split cleanly across stdin chunk boundary
  const cjkPayload = Buffer.from(JSON.stringify({
    jsonrpc: '2.0',
    id: 901,
    method: 'tools/call',
    params: { name: 'mindmem_remember', arguments: { cwd, key: 'cjk-rule', quote: '发布前检查数据库迁移' } },
  }) + '\n', 'utf8')
  const splitIdx = cjkPayload.indexOf(Buffer.from('数')) + 1
  const cjkReply = new Promise<Record<string, unknown>>(resolveFn => {
    const onData = (chunk: string) => {
      for (const l of chunk.split('\n')) {
        if (!l.trim()) continue
        const msg = JSON.parse(l) as Record<string, unknown>
        if (msg.id === 901) {
          mcp.child.stdout.off('data', onData)
          resolveFn(msg)
        }
      }
    }
    mcp.child.stdout.on('data', onData)
  })
  mcp.child.stdin.write(cjkPayload.subarray(0, splitIdx))
  await new Promise(r => setTimeout(r, 20))
  mcp.child.stdin.write(cjkPayload.subarray(splitIdx))
  expect((await cjkReply).result).toMatchObject({ content: [{ type: 'text', text: 'Saved cjk-rule' }] })
})

it('uses optional /v1/embeddings inside mindmem_recall for cross-language queries', async () => {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'mindmem-mcp-emb-')))
  const cwd = join(home, 'workspace')
  mkdirSync(cwd)

  const embedAxis = (text: string) => {
    const v = Array.from({ length: 16 }, () => 0)
    if (/(?:deploy|部署|docker|上线)/iu.test(text)) v[0] = 1
    else if (/(?:lint|检查|format)/iu.test(text)) v[1] = 1
    else v[2] = 1
    return v
  }
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const { input } = JSON.parse(raw) as { input: string[] }
    res.end(JSON.stringify({
      data: input.map((text, index) => ({ index, embedding: embedAxis(text) })),
    }))
  })
  onTestFinished(() => { server.close(); rmSync(home, { recursive: true, force: true }) })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))

  const port = (server.address() as { port: number }).port
  const cfgPath = join(home, 'mcp-cfg.json')
  writeFileSync(cfgPath, JSON.stringify({
    scope: 'all',
    embedding: { endpoint: `http://127.0.0.1:${port}/v1`, model: 'bge-m3' },
  }), { mode: 0o600 })

  const mcp = new McpClient(home, { MINDMEM_CONFIG: cfgPath })
  clients.push(mcp)
  await mcp.request('initialize')
  mcp.notify('notifications/initialized')

  await mcp.request('tools/call', {
    name: 'mindmem_remember',
    arguments: { cwd, key: 'deploy-cmd', quote: 'Run docker compose up -d on staging' },
  })
  await mcp.request('tools/call', {
    name: 'mindmem_remember',
    arguments: { cwd, key: 'lint-cmd', quote: 'Run eslint cleanly' },
  })

  // Cross-language query: Chinese prompt matches English docker note semantically
  const recalled = await mcp.request('tools/call', {
    name: 'mindmem_recall',
    arguments: { cwd, query: '服务如何部署上线？' },
  })
  const text = (recalled.result as { content: { text: string }[] }).content[0]!.text
  expect(text).toContain('Run docker compose up -d on staging')
  expect(text).not.toContain('eslint')
})

it('keeps an explicit MCP client isolated through reads, writes and deletion in a shared project', async () => {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'mindmem-stores-')))
  const cwd = join(home, 'workspace')
  mkdirSync(cwd)
  onTestFinished(() => rmSync(home, { recursive: true, force: true }))
  const file = join(home, 'config.json')
  writeFileSync(file, JSON.stringify({ scope: 'all', sharedStore: true }), { mode: 0o600 })
  const shared = new McpClient(home, { MINDMEM_CONFIG: file })
  const isolated = new McpClient(home, { MINDMEM_CONFIG: file }, ['--client', 'codex'])
  clients.push(shared, isolated)
  async function call(client: McpClient, method: string, quote?: string) {
    const reply = await client.request('tools/call', { name: 'mindmem_' + method, arguments: { cwd, key: 'build', quote } })
    return JSON.stringify(reply.result)
  }
  expect(await call(shared, 'remember', 'Shared build')).toContain('Saved build')
  expect(await call(isolated, 'remember', 'Codex build')).toContain('Saved build')
  expect(await call(isolated, 'show')).toContain('Codex build')
  expect(await call(shared, 'show')).toContain('Shared build')
  expect(await call(isolated, 'forget')).toContain('Removed build')
  expect(await call(shared, 'show')).toContain('Shared build')
})

it('rejects conflicting MCP store arguments before serving requests', () => {
  const result = spawnSync(process.execPath, [resolve('plugins/mindmem/mindmem'), 'mcp', '--client', 'codex', '--shared'],
    { encoding: 'utf8', input: '', timeout: 5000 })
  expect(result.status).toBe(2)
  expect(result.stderr).toContain('Usage:')
})

it('reads a legacy client store before migrating it on an MCP deletion', async () => {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'mindmem-legacy-')))
  onTestFinished(() => rmSync(home, { recursive: true, force: true }))
  const cwd = join(home, 'repo')
  mkdirSync(cwd)
  mkdirSync(join(home, '.mindmem'))
  const db = new DatabaseSync(join(home, '.mindmem', 'claude.sqlite'))
  try {
    db.exec('CREATE TABLE notes (project TEXT, key TEXT, quote TEXT, session TEXT, time INTEGER, PRIMARY KEY (project, key)) STRICT')
    db.exec('CREATE TABLE paused (project TEXT PRIMARY KEY) STRICT')
    db.prepare('INSERT INTO notes VALUES (?, ?, ?, ?, ?)').run(
      createHash('sha256').update(cwd).digest('hex'), 'legacy', 'Legacy build rule', 'original', Date.now())
  } finally { db.close() }
  const client = new McpClient(home, {}, ['--client', 'claude'])
  clients.push(client)
  const call = async (name: string) => JSON.stringify((await client.request('tools/call', {
    name, arguments: { cwd, key: 'legacy' },
  })).result)
  expect(await call('mindmem_show')).toContain('Legacy build rule')
  expect(await call('mindmem_forget')).toContain('Removed legacy')
  expect(await call('mindmem_show')).not.toContain('Legacy build rule')
})

it('rejects oversized UTF-8 messages once per line and resumes at the next request', () => {
  const ping = (id: number, padding: string) => JSON.stringify({ jsonrpc: '2.0', id, method: 'ping', params: { padding } })
  const input = [ping(1, '数'.repeat(360000)), ping(2, 'x'.repeat(3 * 1024 * 1024)), ping(3, '')].join('\n')
  const result = spawnSync(process.execPath, [resolve('plugins/mindmem/mindmem'), 'mcp'], {
    encoding: 'utf8', input, timeout: 10000,
  })
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout.trim().split('\n').map(line => JSON.parse(line))).toMatchObject([
    { id: null, error: { message: 'Message too large' } },
    { id: null, error: { message: 'Message too large' } },
    { id: 3, result: {} },
  ])
}, 15000)

type StateFrame = {
  prompt: string
  states: Record<string, { id: string; key: string; sources: string[] }[]>
  notes: { key: string; id: string; feedback?: unknown }[]
  report?: { key: string; outcome: string; evidence: string }
}

async function stateClient() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'mindmem-state-')))
  const cwd = join(home, 'project')
  mkdirSync(cwd)
  const file = join(home, 'config.json')
  const frames: StateFrame[] = []
  let respond = (_: StateFrame): object => ({ S: [], V: [] })
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const part of req) raw += part
    const frame: StateFrame = JSON.parse(JSON.parse(raw).messages[1].content)
    frames.push(frame)
    const content = JSON.stringify(respond(frame))
    res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }))
  })
  onTestFinished(() => { server.close(); rmSync(home, { recursive: true, force: true }) })
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
  const configure = (projectState: unknown = true) => writeFileSync(file, JSON.stringify({
    root: cwd, sharedStore: true, model: 'fixture', port: (server.address() as { port: number }).port, projectState,
  }), { mode: 0o600 })
  configure()
  const mcp = new McpClient(home, { MINDMEM_CONFIG: file })
  clients.push(mcp)
  const call = async (name: string, args: object = {}) => {
    const msg = await mcp.request('tools/call', { name: 'mindmem_' + name, arguments: { cwd, ...args } })
    const result = msg.result as { isError?: boolean; content: [{ text: string }] }
    return { error: Boolean(result.isError), text: result.content[0].text }
  }
  function hook(prompt?: string, host = 'codex') {
    return new Promise<string>((ok, fail) => {
      const p = execFile(process.execPath, [resolve('plugins/mindmem/hook.ts'), host], {
        cwd, env: { HOME: home, USERPROFILE: home, MINDMEM_CONFIG: file, PATH: process.env.PATH },
      }, (error, stdout) => error ? fail(error) : ok(JSON.parse(stdout).hookSpecificOutput?.additionalContext ?? ''))
      p.stdin!.end(JSON.stringify({
        cwd, session_id: 'task', prompt, hook_event_name: prompt ? 'UserPromptSubmit' : 'Stop',
        last_assistant_message: prompt ? undefined : 'assistant text must stay local',
      }))
    })
  }
  return { cwd, call, hook, configure, frames, reply: (fn: typeof respond) => { respond = fn } }
}

it('shares grounded states, corrections and reported reuse between hooks and MCP without DSH', async () => {
  const { call, hook, reply, frames } = await stateClient()
  const prompt = 'Always check the release manifest before publishing'
  reply(() => ({ S: [], V: [], remember: { key: 'release', scope: 'durable', quote: prompt, slot: 'project.release' } }))
  await hook(prompt)
  expect((await call('show', { key: 'auto-release' })).text).toContain('No matching')
  await hook()
  expect(frames).toHaveLength(1)
  reply(() => ({ S: ['S1'], V: [], tau: 'invented instruction', remember: { key: 'bad', scope: 'durable', quote: '发布' } }))
  const chosen = await call('recall', { query: '发布' })
  expect(chosen.text).toContain(prompt)
  expect(chosen.text).not.toContain('invented instruction')
  expect(frames.at(-1)?.states['project.release']).toMatchObject([{ id: 'S1', key: 'auto-release' }])
  expect(Object.keys(frames.at(-1)!.states)).toHaveLength(10)
  expect((await call('show', { key: 'auto-bad' })).text).toContain('No matching')
  const { key, revision } = JSON.parse(chosen.text.split('\n')[1]!)
  expect(revision).toMatch(/^[a-f0-9]{64}$/u)
  const report = { key, revision, outcome: 'failure', evidence: 'The manifest check failed on Linux' }
  reply(() => ({ S: [], V: [], feedback: { key, quote: 'check failed on Linux' } }))
  expect((await call('learn', { prompt: 'Review this failed check', report })).error).toBe(false)
  reply(() => ({ S: [], V: ['V2'] }))
  expect(await hook('怎么做版本发布', 'claude')).toContain(prompt)
  expect(frames.at(-1)?.notes[0]?.feedback).toEqual({ source: 'host', outcome: 'failure' })
  expect(JSON.stringify(frames.at(-1))).not.toContain('check failed on Linux')
  const corrected = 'Always verify the release with CI instead'
  reply(() => ({ S: [], V: [], decision: 'update', remember: { key, scope: 'durable', quote: corrected, slot: 'project.build_test' } }))
  expect((await call('learn', { prompt: corrected })).text).toContain(key)
  expect((await call('show', { key })).text).toContain(corrected)
  const before = frames.length
  expect((await call('learn', { prompt: 'Retry', report })).error).toBe(true)
  expect(frames).toHaveLength(before)
  reply(() => ({ S: ['S1'], V: [] }))
  expect(await hook('编译')).toContain(corrected)
  expect(frames.at(-1)?.notes[0]?.feedback).toBeUndefined()
  expect(frames.at(-1)?.states['project.build_test']).toHaveLength(1)
}, 20000)

it('links cited sources, invalidates changed sources and never renders model prose', async () => {
  const { call, reply, frames } = await stateClient()
  await call('remember', { key: 'workflow', quote: 'Build for Linux' })
  await call('remember', { key: 'check', quote: 'Use the release pipeline' })
  reply(() => ({ S: [], V: [], updates: [{ key: 'workflow', dimension: 'team.workflows', sources: ['workflow', 'check'] }] }))
  await call('learn', { prompt: 'These two steps belong together' })
  reply(() => ({ S: { 'team.workflows': ['S2'] }, V: [], tau: 'no invented commands' }))
  const output = await call('recall', { query: '打包流程' })
  expect(output.text).toContain('Build for Linux')
  expect(output.text).toContain('Use the release pipeline')
  expect(output.text).not.toContain('invented')
  expect((await call('recall', { query: '打包流程', limit: 1 })).text).toContain('No matching')
  expect(frames.at(-1)?.states['team.workflows']).toMatchObject([{ sources: ['workflow', 'check'] }])
  await call('forget', { key: 'check' })
  await call('remember', { key: 'check', quote: 'Replaced step' })
  expect((await call('recall', { query: '打包流程' })).text).not.toContain('Replaced step')
  expect(frames.at(-1)?.states['team.workflows']).toEqual([])
})

it('keeps model learning opt-in and rejects ungrounded or revoked in-flight proposals', async () => {
  const { call, configure, frames, reply } = await stateClient()
  const prompt = 'Use cargo for builds'
  configure(false)
  expect((await call('learn', { prompt })).error).toBe(true)
  await call('remember', { key: 'manual', quote: 'Use make' })
  expect((await call('recall', { query: 'make' })).text).toContain('Use make')
  configure()
  expect((await call('learn', { prompt: 'Do not save this to memory. Use make' })).error).toBe(true)
  expect((await call('learn', { prompt, report: { outcome: 'success' } })).error).toBe(true)
  expect(frames).toHaveLength(0)
  reply(() => ({ S: [], V: [], remember: { key: 'build', scope: 'durable', quote: 'invented' } }))
  await call('learn', { prompt })
  expect((await call('show', { key: 'auto-build' })).text).toContain('No matching')
  reply(() => {
    configure(false)
    return { S: [], V: [], remember: { key: 'build', scope: 'durable', quote: prompt } }
  })
  await call('learn', { prompt })
  expect((await call('show', { key: 'auto-build' })).text).toContain('No matching')
  expect(frames).toHaveLength(2)
})

it('binds a first-task outcome only to a newly admitted rule and requires evidence to change it', async () => {
  const { call, reply, frames, cwd } = await stateClient()
  const key = 'auto-linux'
  const prompt = 'For Linux release builds always use make verify'
  const report = { outcome: 'failure', evidence: 'make verify: missing SDK' }
  writeFileSync(join(cwd, 'package.json'), '{}')
  reply(() => ({ S: [], V: [], remember: { key, scope: 'durable', quote: prompt, slot: 'project.build_test' },
    feedback: { quote: 'missing SDK' } }))
  expect((await call('learn', { prompt, report })).text).toContain(key)
  reply(() => ({ S: [], V: ['V2'] }))
  const original = await call('recall', { query: 'Linux' })
  const { revision } = JSON.parse(original.text.split('\n')[1]!)
  expect(frames.at(-1)?.notes[0]?.feedback).toEqual({ source: 'host', outcome: 'failure' })
  const success = { key, revision, outcome: 'success', evidence: 'make verify passed' }
  reply(() => ({ S: [], V: [], feedback: { key, quote: 'all green' } }))
  expect((await call('learn', { prompt, report: success })).text).toContain('No supported changes')
  reply(() => ({ S: [], V: [], feedback: { key, quote: 'make verify passed' } }))
  await call('learn', { prompt, report: success })
  expect(frames.at(-1)?.notes[0]?.feedback).toEqual({ source: 'host', outcome: 'failure' })
  reply(() => ({ S: [], V: ['V2'] }))
  await call('recall', { query: 'Linux' })
  expect(frames.at(-1)?.notes[0]?.feedback).toEqual({ source: 'host', outcome: 'success' })
  const count = frames.length
  writeFileSync(join(cwd, 'package.json'), '{"name":"new"}')
  expect((await call('learn', { prompt, report: success })).error).toBe(true)
  expect(frames).toHaveLength(count)
  expect((await call('recall', { query: 'Linux' })).text).toContain('staleFiles')
})

it('rejects conflicting selection, temporary writes, protected updates and incomplete links', async () => {
  const { call, reply } = await stateClient()
  const key = 'auto-manual'
  const prompt = 'Use pnpm for this run'
  await call('remember', { key, quote: 'Use bun' })
  const fact = { key: 'tmp', scope: 'durable', quote: prompt }
  for (const invalid of [
    { S: ['V2'], V: [] }, { S: ['S1'], V: [], abstain: true }, { S: [], V: [], scope: 'temporary' },
  ]) {
    reply(() => ({ ...invalid, remember: fact }))
    await call('learn', { prompt })
    expect((await call('show', { key: 'auto-tmp' })).text).toContain('No matching')
  }
  reply(() => ({ S: [], V: [], decision: 'update', remember: { ...fact, key },
    updates: [{ key, dimension: 'project.goals', sources: [key, 'invented-key'] }] }))
  await call('learn', { prompt })
  expect((await call('show', { key })).text).toContain('Use bun')
  reply(() => ({ S: { 'project.goals': ['S1'] }, V: [] }))
  expect((await call('recall', { query: 'bun' })).text).not.toContain('Use bun')
})

it('revokes in-flight model work across a pause/resume cycle in another client', async () => {
  const { call, reply, cwd, frames } = await stateClient()
  const dbPath = join(cwd, '..', '.mindmem', 'shared.sqlite')
  const prompt = 'Always run tests'
  reply(() => {
    const db = new DatabaseSync(dbPath)
    try {
      const project = createHash('sha256').update(cwd).digest('hex')
      db.prepare('INSERT INTO paused VALUES (?)').run(project)
      db.prepare('DELETE FROM paused WHERE project = ?').run(project)
    } finally { db.close() }
    return { S: [], V: [], remember: { key: 'checks', scope: 'durable', quote: prompt } }
  })
  expect((await call('learn', { prompt })).error).toBe(true)
  expect(frames).toHaveLength(1)
  expect((await call('show', { key: 'auto-checks' })).text).toContain('No matching')
})

it('keeps the newer MCP consolidation when an older hook finishes after it', async () => {
  const { call, hook, frames, reply } = await stateClient()
  for (const key of ['build', 'local', 'remote']) await call('remember', { key, quote: 'Configure ' + key })
  const link = (target: string) => ({
    S: [], V: [], updates: [{ key: 'build', dimension: 'team.workflows', sources: ['build', target] }],
  })
  reply(() => link('local'))
  await hook('Link the build to local')
  reply(() => link('remote'))
  expect((await call('learn', { prompt: 'The current build uses the remote' })).text).toContain('Updated')
  await hook()
  reply(() => ({ S: [], V: [] }))
  await call('recall', { query: 'build' })
  expect(frames.at(-1)?.states['team.workflows']).toMatchObject([{ sources: ['build', 'remote'] }])
})

it('resolves a reported archived revision before reranking a different task prompt', async () => {
  const { call, frames, reply } = await stateClient()
  await call('remember', { key: 'release', quote: 'Zulu deploy' })
  for (let i = 0; i < 104; i++) await call('remember', { key: 'r' + i, quote: 'Build library ' + i })
  reply(frame => ({ S: [], V: frame.notes.filter(note => note.key === 'release').map(note => note.id) }))
  const output = await call('recall', { query: 'Zulu' })
  const { key, revision, archived } = JSON.parse(output.text.split('\n')[1]!)
  expect(archived).toBe(true)
  reply(() => ({ S: [], V: [], feedback: { key, quote: 'deploy failed' } }))
  const report = { key, revision, outcome: 'failure', evidence: 'deploy failed' }
  expect((await call('learn', { prompt: 'Finish library build', report })).text).toContain('Updated')
  expect(frames.at(-1)?.notes[0]?.key).toBe('release')
}, 20000)

it('allows one-turn selection without retaining temporary links or outcomes', async () => {
  const { call, frames, reply, hook } = await stateClient()
  await call('remember', { key: 'ship', quote: 'Check release' })
  await call('remember', { key: 'extra', quote: 'Experimental checks' })
  const updates = [{ key: 'ship', dimension: 'project.release', sources: ['ship', 'extra'] }]
  reply(({ notes }) => ({ S: [], V: [notes.find(n => n.key === 'extra')!.id], decision: 'temporary', updates }))
  expect(await hook('For this release only, run extra checks')).toContain('Experimental checks')
  await hook()
  reply(() => ({ S: [], V: [], scope: 'temporary', updates }))
  expect((await call('learn', { prompt: 'For this one run link the checks' })).text).toContain('No supported changes')
  expect(frames.at(-1)?.states['project.release']).toEqual([])
})

it('does not inject a linked group invalidated during hook model selection', async () => {
  const { call, reply, hook, cwd } = await stateClient()
  await call('remember', { key: 'build', quote: 'Build app' })
  await call('remember', { key: 'local', quote: 'Use local cache' })
  reply(() => ({ S: [], V: [], updates: [{ key: 'build', dimension: 'team.workflows', sources: ['build', 'local'] }] }))
  await call('learn', { prompt: 'Build with local cache' })
  reply(({ states }) => {
    const db = new DatabaseSync(join(cwd, '..', '.mindmem', 'shared.sqlite'))
    try {
      db.prepare("DELETE FROM note_state WHERE key = 'build'").run()
    } finally { db.close() }
    return { S: [states['team.workflows']![0]!.id], V: [] }
  })
  expect(await hook('How do I build this?')).toBe('')
})
