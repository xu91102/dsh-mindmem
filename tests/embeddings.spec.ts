import { expect, it, onTestFinished } from 'vitest'
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { loadClientConfig } from '../plugins/mindmem/config.ts'
import { packVector, unpackVector } from '../plugins/mindmem/embeddings.ts'

it('validates embedding config options and packs/unpacks normalized Float32 vectors', () => {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'mindmem-emb-cfg-')))
  const cwd = join(home, 'app')
  mkdirSync(cwd)
  onTestFinished(() => rmSync(home, { recursive: true, force: true }))

  const write = (name: string, obj: unknown) => {
    const file = join(home, name)
    writeFileSync(file, JSON.stringify(obj), { mode: 0o600 })
    return file
  }
  const ok = loadClientConfig(write('ok.json', {
    scope: 'all',
    embedding: { endpoint: 'http://127.0.0.1:11434/', model: 'bge-m3', apiKeyEnv: 'EMB_KEY' },
  }), cwd)
  expect(ok?.embedding).toEqual({
    url: 'http://127.0.0.1:11434/v1/embeddings',
    model: 'bge-m3',
    apiKeyEnv: 'EMB_KEY',
  })
  expect(loadClientConfig(write('slash.json', {
    scope: 'all',
    embedding: { endpoint: 'https://api.example.com/v1/embeddings/', model: 'text-embedding-3-small' },
  }), cwd)?.embedding?.url).toBe('https://api.example.com/v1/embeddings')

  expect(() => loadClientConfig(write('http.json', {
    scope: 'all', embedding: { endpoint: 'http://example.com/v1', model: 'm' },
  }), cwd)).toThrow('https or loopback')
  expect(() => loadClientConfig(write('literal.json', {
    scope: 'all', embedding: { endpoint: 'https://example.com/v1', model: 'm', apiKey: 'sk-123456' },
  }), cwd)).toThrow('apiKeyEnv')

  const sample = new Float32Array([0.6, 0.8, 0, 0, 0, 0, 0, 0])
  const unpacked = unpackVector(packVector(sample))
  expect(unpacked).toHaveLength(8)
  expect(unpacked![0]).toBeCloseTo(0.6, 5)
  expect(unpacked![1]).toBeCloseTo(0.8, 5)
  expect(unpackVector(new Uint8Array(7))).toBeUndefined()
})

async function embeddedProject() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'mindmem-emb-hook-')))
  const cwd = join(home, 'repo')
  mkdirSync(cwd)

  const batches: string[][] = []
  let duringRequest: (() => Promise<void>) | undefined
  const auths: (string | undefined)[] = []
  const vectorFor = (text: string) => {
    const vec = Array.from({ length: 16 }, () => 0)
    if (/(?:migrate|迁移|database|数据库)/iu.test(text)) vec[0] = 1
    else if (/(?:pnpm|install|依赖)/iu.test(text)) vec[1] = 1
    else vec[2] = 1
    return vec
  }
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    auths.push(req.headers.authorization)
    const { input } = JSON.parse(raw) as { input: string[] }
    batches.push(input)
    if (duringRequest) await duringRequest()
    res.end(JSON.stringify({
      data: input.map((text, index) => ({ index, embedding: vectorFor(text).slice(0, req.url === '/small/v1/embeddings' ? 8 : 16) })),
    }))
  })
  onTestFinished(() => { server.close(); rmSync(home, { recursive: true, force: true }) })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  const port = (server.address() as { port: number }).port

  const cfgPath = join(home, 'emb.json')
  const configure = (path: string) => writeFileSync(cfgPath, JSON.stringify({
    scope: 'all',
    embedding: { endpoint: `http://127.0.0.1:${port}${path}`, model: 'nomic-embed-text', apiKeyEnv: 'EMB_TOKEN' },
  }), { mode: 0o600 })
  configure('/v1')

  const hook = (prompt: string) => new Promise<Record<string, unknown>>((ok, fail) => {
    const child = execFile(process.execPath, [resolve('plugins/mindmem/hook.ts'), 'claude'], {
      cwd,
      env: { HOME: home, USERPROFILE: home, MINDMEM_CONFIG: cfgPath, EMB_TOKEN: 'emb-secret', PATH: process.env.PATH },
    }, (error, stdout) => error ? fail(error) : ok(JSON.parse(stdout)))
    child.stdin!.end(JSON.stringify({ cwd, session_id: 'emb-s1', hook_event_name: 'UserPromptSubmit', prompt }))
  })

  const bin = resolve('plugins/mindmem/mindmem')
  return { hook, server, cwd, home, batches, auths, bin, cfgPath, configure,
    during(action: () => Promise<void>) { duringRequest = action } }
}

it('re-embeds notes when a different endpoint uses the same model name', async () => {
  const { hook, batches, configure } = await embeddedProject()
  const query = '怎么执行数据库迁移？'
  const quote = 'Run prisma migrate deploy'
  configure('/small')
  expect((await hook('mindmem set db ' + quote)).reason).toContain('Saved db')
  expect(JSON.stringify(await hook(query))).toContain(quote)
  configure('/v1')
  const switched = await hook(query)
  expect(batches[1]).toEqual([query, 'db: ' + quote])
  expect(JSON.stringify(switched)).toContain(quote)
  configure('/v1/embeddings/')
  expect(JSON.stringify(await hook(query))).toContain(quote)
  expect(batches[2]).toEqual([query])
}, 15000)

it.each(['pause', 'forget db', 'set db Use a different command'])('discards stale embedding results during %s', async command => {
  const { hook, home, during } = await embeddedProject()
  expect((await hook('mindmem set db Run prisma migrate deploy')).reason).toContain('Saved db')
  let response: unknown
  during(async () => { response = (await hook('mindmem ' + command)).reason })
  const recall = await hook('How to migrate the database?')
  expect(response).toMatch(/paused|Removed db|Saved db/)
  expect(JSON.stringify(recall)).not.toContain('Run prisma migrate deploy')
  const db = new DatabaseSync(join(home, '.mindmem', 'claude.sqlite'), { readOnly: true })
  try {
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='note_vectors'").get()) {
      expect(db.prepare('SELECT key FROM note_vectors').all()).toEqual([])
    }
  } finally { db.close() }
}, 15000)

it('caches note_vectors for cross-language hook recall and falls back to lexical recall when offline', async () => {
  const { hook, home, server, cwd, batches, auths, bin, cfgPath } = await embeddedProject()
  expect((await hook('mindmem set db Run prisma migrate deploy')).reason).toContain('Saved db')
  expect((await hook('mindmem set pkg Always use pnpm install')).reason).toContain('Saved pkg')

  // Turn 1: Chinese question recalls English migration note and caches both vectors in note_vectors
  const t1 = await hook('怎么执行数据库迁移？')
  const ctx1 = (t1.hookSpecificOutput as { additionalContext: string }).additionalContext
  expect(ctx1).toContain('Run prisma migrate deploy')
  expect(ctx1).not.toContain('pnpm install')
  expect(auths[0]).toBe('Bearer emb-secret')
  expect(batches[0]).toHaveLength(3)

  // Verify vectors persisted as SQLite BLOBs while notes table kept 6 columns
  const db = new DatabaseSync(join(home, '.mindmem', 'claude.sqlite'))
  try {
    expect((db.prepare('SELECT COUNT(*) AS n FROM note_vectors').get() as { n: number }).n).toBe(2)
    expect(db.prepare('PRAGMA table_info(notes)').all()).toHaveLength(6)
  } finally { db.close() }

  // Turn 2: Cached note vectors are reused; only the query is encoded
  const t2 = await hook('数据库迁移怎么做？')
  expect((t2.hookSpecificOutput as { additionalContext: string }).additionalContext).toContain('Run prisma migrate deploy')
  expect(batches[1]).toHaveLength(1)

  // Doctor verifies embedding endpoint too
  const docRes = await new Promise<{ code: number; out: string }>(ok => {
    execFile(process.platform === 'win32' ? process.execPath : bin, process.platform === 'win32' ? [bin, 'doctor'] : ['doctor'], {
      cwd, env: { HOME: home, USERPROFILE: home, MINDMEM_CONFIG: cfgPath, EMB_TOKEN: 'emb-secret', PATH: process.env.PATH },
    }, (err, stdout, stderr) => ok({ code: err ? Number(err.code ?? 1) : 0, out: stdout + stderr }))
  })
  expect(docRes.code, docRes.out).toBe(0)
  expect(docRes.out).toMatch(/OK Embedding endpoint/)

  // Close server -> hook gracefully falls back to lexical recall
  await new Promise<void>(ok => server.close(() => ok()))
  const offline = await hook('Run pnpm install please')
  expect((offline.hookSpecificOutput as { additionalContext: string }).additionalContext).toContain('Always use pnpm install')
}, 30000)
