import { afterEach, expect, it, onTestFinished } from 'vitest'
import { spawn, spawnSync } from 'node:child_process'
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
    'mindmem_recall', 'mindmem_remember', 'mindmem_forget', 'mindmem_list', 'mindmem_show', 'mindmem_status',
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
