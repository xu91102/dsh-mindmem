import { expect, it, onTestFinished } from 'vitest'
import { execFile } from 'node:child_process'
import { chmodSync, cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadClientConfig } from '../plugins/mindmem/config.ts'

function setup() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'mindmem setup ')))
  onTestFinished(() => rmSync(home, { recursive: true, force: true }))
  const cwd = join(home, 'a project')
  const plugin = join(home, 'private plugin')
  mkdirSync(cwd)
  cpSync('plugins/mindmem', plugin, { recursive: true })
  const folder = join(home, '.mindmem')
  const config = join(folder, 'config.json')
  const manifest = JSON.parse(readFileSync(join(plugin, 'package.json'), 'utf8'))
  const run = async (args: string[], input = '', env: Record<string, string> = {}) => {
    expect(manifest.bin?.mindmem).toBe('./mindmem')
    const bin = join(plugin, manifest.bin.mindmem)
    const cmd = process.platform === 'win32' ? process.execPath : bin
    const cmdArgs = process.platform === 'win32' ? [bin, ...args] : args
    return new Promise<{ code: number | string; out: string; stdout: string }>(resolve => {
      const child = execFile(cmd, cmdArgs, {
        cwd, timeout: 12000, env: { HOME: home, USERPROFILE: home, PATH: process.env.PATH, ...env },
      }, (error, stdout, stderr) => resolve({ code: error ? error.code ?? 'killed' : 0, out: stdout + stderr, stdout }))
      child.stdin!.on('error', () => {})
      child.stdin!.end(input)
    })
  }
  return { run, home, folder, config, cwd, plugin }
}

it('initializes the current project from an empty answer and never overwrites a config', async () => {
  const { run, config, cwd } = setup()
  const first = await run(['init'], '\n')
  expect(first.code, first.out).toBe(0)
  expect(first.out).toMatch(/SQLite/)
  if (process.platform !== 'win32') expect(statSync(config).mode & 0o777).toBe(0o600)
  const saved = readFileSync(config, 'utf8')
  expect(JSON.parse(saved)).toEqual({ root: cwd })
  expect(loadClientConfig(config, cwd)?.model).toBeUndefined()
  expect((await run(['init', '--local'])).code).not.toBe(0)
  expect(readFileSync(config, 'utf8')).toBe(saved)
})

it('rejects unsafe endpoints or credentials without writing or printing the input', async () => {
  const { run, config } = setup()
  for (const endpoint of ['http://example.org', 'https://user:doNotPrint@example.org', 'https://example.org/v1?key=doNotPrint']) {
    const result = await run(['init'], endpoint + '\nmock\nMODEL_KEY\n')
    expect(result.code).not.toBe(0)
    expect(result.out).not.toContain('doNotPrint')
    expect(existsSync(config)).toBe(false)
  }
  for (const fields of ['mock\nsk-doNotPrint', 'sk-doNotPrint\nMODEL_KEY', 'mock\nnot a key']) {
    const invalid = await run(['init'], 'https://example.org\n' + fields + '\n')
    expect(invalid.code).toBe(1)
    expect(invalid.out).not.toContain('doNotPrint')
    expect(existsSync(config)).toBe(false)
  }
  const cancelled = await run(['init'], 'https://example.org\n')
  expect(cancelled.code).not.toBe(0)
  expect(existsSync(config)).toBe(false)
})

it('refuses symlinked storage and keeps a concurrent init from clobbering another writer', async () => {
  const { run, folder, home, config } = setup()
  symlinkSync(home, folder, process.platform === 'win32' ? 'junction' : undefined)
  expect((await run(['init', '--local'])).code).not.toBe(0)
  expect(existsSync(join(home, 'config.json'))).toBe(false)
  rmSync(folder)
  const attempts = await Promise.all([run(['init', '--local']), run(['init', '--local'])])
  expect(attempts.filter(x => x.code === 0)).toHaveLength(1)
  if (process.platform !== 'win32') expect(statSync(config).mode & 0o777).toBe(0o600)
})

it('diagnoses interrupted publication without removing either link', async () => {
  const { run, config, folder } = setup()
  expect((await run(['init', '--local'])).code).toBe(0)
  const scratch = mkdtempSync(join(folder, '.init-'))
  const extra = join(scratch, 'config.json')
  linkSync(config, extra)
  const result = await run(['doctor', '--offline'])
  expect(result.code).toBe(1)
  expect(result.out).toMatch(/multiple hard links/)
  expect(statSync(config).nlink).toBe(2)
  expect(existsSync(extra)).toBe(true)
})

it('checks real hook replies in isolated stores and detects a broken registration', async () => {
  const { run, plugin, folder } = setup()
  const result = await run(['doctor'])
  expect(result.code, result.out).toBe(0)
  for (const feature of ['Node', 'SQLite', 'claude', 'codex', 'cursor']) expect(result.out).toContain(feature)
  expect(existsSync(folder)).toBe(false)
  const hooks = join(plugin, 'hooks/codex.json')
  writeFileSync(hooks, readFileSync(hooks, 'utf8').replace('"command"', '"prompt"'))
  const broken = await run(['doctor'])
  expect(broken.code).not.toBe(0)
  expect(broken.out).toMatch(/FAIL.*codex/)
  expect(existsSync(folder)).toBe(false)
}, 15000)

it('uses the real endpoint protocol without sending notes or credentials in diagnostics', async () => {
  const { run, config, cwd, folder } = setup()
  const requests: { url?: string; auth?: string; body: string }[] = []
  let reply = '{"ok":true}'
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push({ url: req.url, auth: req.headers.authorization, body })
    res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: reply } }] }))
  })
  onTestFinished(() => { server.close() })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  const endpoint = 'http://127.0.0.1:' + (server.address() as { port: number }).port + '/v1/'
  const env = { MODEL_KEY: 'test-only-doNotPrint' }
  const init = await run(['init'], [endpoint, 'mock', 'MODEL_KEY', ''].join('\n'), env)
  expect(init.code, init.out).toBe(0)
  expect(init.out + readFileSync(config, 'utf8')).not.toContain(env.MODEL_KEY)
  expect(loadClientConfig(config, cwd)?.model?.apiKeyEnv).toBe('MODEL_KEY')
  expect((await run(['doctor', '--offline'])).code).toBe(0)
  expect((await run(['doctor'])).code).not.toBe(0)
  expect(requests).toHaveLength(0)
  if (process.platform !== 'win32') {
    chmodSync(config, 0o644)
    const exposed = await run(['doctor'], '', env)
    expect(exposed.code).toBe(1)
    expect(exposed.out).toContain('0600')
    expect(requests).toHaveLength(0)
    chmodSync(config, 0o600)
  }
  const good = await run(['doctor'], '', env)
  expect(good.code, good.out).toBe(0)
  expect(good.out).toMatch(/OK.*[Ee]ndpoint/)
  expect(good.out).not.toContain(env.MODEL_KEY)
  expect(requests).toHaveLength(1)
  expect(requests[0]).toMatchObject({ url: '/v1/chat/completions', auth: 'Bearer ' + env.MODEL_KEY })
  expect(requests[0]?.body).not.toContain(cwd)
  expect(requests[0]?.body).not.toContain(env.MODEL_KEY)
  reply = 'doNotPrint'
  const invalid = await run(['doctor'], '', env)
  expect(invalid.code).not.toBe(0)
  expect(invalid.out).not.toContain(reply)
  expect(existsSync(join(folder, 'codex.sqlite'))).toBe(false)
}, 30000)

it('adds extra repositories via mindmem add and supports audit and export commands', async () => {
  const { run, config, cwd, home } = setup()
  const secondRepo = join(home, 'second repo')
  mkdirSync(secondRepo)

  // Cannot add before init
  expect((await run(['add'])).code).toBe(1)
  expect((await run(['init', '--local'])).code).toBe(0)
  expect(JSON.parse(readFileSync(config, 'utf8'))).toEqual({ root: cwd })

  // Run mindmem add from a second repository -> upgrades root to projects[] and enables sharedStore
  const { execFile: exec } = await import('node:child_process')
  const { resolve } = await import('node:path')
  const bin = resolve('plugins/mindmem/mindmem')
  const runAt = (dir: string, args: string[]) => new Promise<{ code: number; out: string }>(res => {
    exec(process.platform === 'win32' ? process.execPath : bin, process.platform === 'win32' ? [bin, ...args] : args, {
      cwd: dir, env: { HOME: home, USERPROFILE: home, PATH: process.env.PATH },
    }, (err, stdout, stderr) => res({ code: err ? Number(err.code ?? 1) : 0, out: stdout + stderr }))
  })
  const added = await runAt(secondRepo, ['add', '--shared', '--archive'])
  expect(added.code, added.out).toBe(0)
  const updatedCfg = JSON.parse(readFileSync(config, 'utf8')) as { projects: string[]; sharedStore?: boolean; archive?: boolean }
  expect(updatedCfg.projects).toEqual([cwd, realpathSync.native(secondRepo)])
  expect(updatedCfg.sharedStore).toBe(true)
  expect(updatedCfg.archive).toBe(true)

  // Seed active, pinned, and stale notes directly in shared.sqlite and verify audit + export
  const { initialize, change, hash, resolveClientFileRefs } = await import('../plugins/mindmem/store.ts')
  const pkg = join(cwd, 'package.json')
  writeFileSync(pkg, '{"name":"a-project","version":"1.0.0"}')
  {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(join(home, '.mindmem', 'shared.sqlite'))
    try {
      initialize(db, { archive: true })
      const refs = resolveClientFileRefs(cwd, ['package.json'])
      const proj = hash(cwd)
      change(db, proj, 'cli', { action: 'set', key: 'build', quote: 'Run pnpm verify' }, Date.now(), false, { fileRefs: refs })
      change(db, proj, 'cli', { action: 'pin', key: 'build' }, Date.now(), false)
      change(db, proj, 'cli', { action: 'set', key: 'note', quote: 'Plain rule' }, Date.now(), false)
    } finally { db.close() }
  }

  writeFileSync(pkg, '{"name":"a-project","version":"2.0.0"}')
  const auditJson = await run(['audit', '--json'])
  expect(auditJson.code, auditJson.out).toBe(0)
  const report = JSON.parse(auditJson.stdout) as { summary: { active: number; pinned: number; stale: number }; notes: { key: string; staleFiles?: string[] }[] }
  expect(report.summary).toMatchObject({ active: 2, pinned: 1, stale: 1 })
  expect(report.notes.find(n => n.key === 'build')?.staleFiles).toEqual(['package.json'])

  const exportedMd = await run(['export', '--format', 'md', '--pinned'])
  expect(exportedMd.code, exportedMd.out).toBe(0)
  expect(exportedMd.stdout).toContain('**`build`**')
  expect(exportedMd.stdout).not.toContain('Plain rule')
  expect(exportedMd.stdout).toContain('stale: package.json')
})

it('omits paused stores from audit and export until the project resumes', async () => {
  const { run, cwd, folder } = setup()
  const { DatabaseSync } = await import('node:sqlite')
  const { initialize, change, hash } = await import('../plugins/mindmem/store.ts')
  expect((await run(['init', '--local', '--shared'])).code).toBe(0)
  const db = new DatabaseSync(join(folder, 'shared.sqlite'))
  try {
    initialize(db)
    const project = hash(cwd)
    change(db, project, 'session', { action: 'set', key: 'policy', quote: 'Run project checks' }, Date.now())
    change(db, project, 'session', { action: 'pause' }, Date.now())
    expect(JSON.parse((await run(['audit', '--json'])).stdout)).toMatchObject({
      stores: [{ store: 'shared', paused: true }], notes: [],
    })
    expect((await run(['export'])).stdout).not.toContain('Run project checks')
    expect(JSON.parse((await run(['export', '--format', 'json'])).stdout).rules).toEqual([])
    change(db, project, 'session', { action: 'resume' }, Date.now())
    expect((await run(['export'])).stdout).toContain('Run project checks')
  } finally { db.close() }
}, 15000)
