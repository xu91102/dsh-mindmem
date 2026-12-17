import { expect, it, onTestFinished } from 'vitest'
import { execFile } from 'node:child_process'
import { chmodSync, cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadClientConfig } from '../plugins/mindmem/config.ts'

function setup() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'mindmem setup ')))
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
    return new Promise<{ code: number | string; out: string }>(resolve => {
      const child = execFile(join(plugin, manifest.bin.mindmem), args, {
        cwd, timeout: 12000, env: { HOME: home, USERPROFILE: home, PATH: process.env.PATH, ...env },
      }, (error, stdout, stderr) => resolve({ code: error ? error.code ?? 'killed' : 0, out: stdout + stderr }))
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
  expect(statSync(config).mode & 0o777).toBe(0o600)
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
  symlinkSync(home, folder)
  expect((await run(['init', '--local'])).code).not.toBe(0)
  expect(existsSync(join(home, 'config.json'))).toBe(false)
  rmSync(folder)
  const attempts = await Promise.all([run(['init', '--local']), run(['init', '--local'])])
  expect(attempts.filter(x => x.code === 0)).toHaveLength(1)
  expect(statSync(config).mode & 0o777).toBe(0o600)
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
  chmodSync(config, 0o644)
  const exposed = await run(['doctor'], '', env)
  expect(exposed.code).toBe(1)
  expect(exposed.out).toContain('0600')
  expect(requests).toHaveLength(0)
  chmodSync(config, 0o600)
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
