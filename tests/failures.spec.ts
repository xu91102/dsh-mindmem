import { expect, it, onTestFinished, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { runCheck, source } from '../plugins/mindmem/check.ts'
import { loadClientConfig, loadProfile } from '../plugins/mindmem/config.ts'
import { prepareRecall } from '../plugins/mindmem/store.ts'
import { verifiedAsset } from '../src/assets.ts'

const marker = 'private-sentinel-924'
function project() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), marker)))
  onTestFinished(() => rmSync(home, { recursive: true, force: true }))
  const cwd = join(home, 'work')
  const config = join(home, marker + '.json')
  mkdirSync(cwd)
  function invoke(script: string, args: string[], input = '', useDefault = false) {
    const result = spawnSync(process.execPath, [resolve('plugins/mindmem', script), ...args], {
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: home, USERPROFILE: home, MINDMEM_CONFIG: useDefault ? undefined : config },
      cwd, input, timeout: 8000, encoding: 'utf8', windowsHide: true,
    })
    expect(result.stderr).not.toContain(marker)
    return result
  }
  return { home, cwd, config, invoke }
}

it('rejects missing or invalid repair inputs before launching a checker without exposing paths', async () => {
  const { cwd, config } = project()
  const profile = { root: cwd, file: 'subject.py', python: process.execPath, line: 1, test: 'assert False' }
  expect(() => source(profile)).toThrow(/^Repair source unavailable \(ENOENT\)$/)
  await expect(runCheck(profile)).rejects.toThrow(/^Repair source unavailable \(ENOENT\)$/)
  expect(() => loadProfile(config, cwd)).toThrow(/^Config unavailable \(ENOENT\)$/)
  writeFileSync(config, '{"root": "' + marker + '", "x": !}', { mode: 0o600 })
  expect(() => loadClientConfig(config, cwd)).toThrow(/^Config unavailable \(INVALID_DATA\)$/)
  writeFileSync(join(cwd, profile.file), Buffer.from([0xff, 0xff]))
  expect(() => source(profile)).toThrow(/^Repair source unavailable \(INVALID_DATA\)$/)
})

it('keeps missing and untrusted model files distinct without reflecting their paths', async () => {
  const { config } = project()
  await expect(verifiedAsset(config, 'x')).rejects.toMatchObject({ message: 'mindmem: model asset unavailable (ENOENT)' })
  writeFileSync(config, marker)
  await expect(verifiedAsset(config, 'x')).rejects.toMatchObject({ message: 'mindmem: bad checksum for model asset' })
})

it('reports inaccessible explicit config on stderr, skips automatic hooks and keeps MCP alive', () => {
  const { home, cwd, invoke } = project()
  const hook = (prompt: string) => invoke('hook.mjs', ['codex'], JSON.stringify({
    cwd, session_id: marker, hook_event_name: 'UserPromptSubmit', prompt,
  }))
  const auto = hook('Please inspect ' + marker)
  expect(auto.status).toBe(0)
  expect(JSON.parse(auto.stdout)).toEqual({})
  expect(auto.stderr).toContain('mindmem: config (ENOENT)')
  expect(JSON.parse(hook('mindmem status').stdout)).toMatchObject({ decision: 'block', reason: expect.stringContaining('private config') })
  const cli = invoke('mindmem', ['audit'])
  expect(cli.status).toBe(1)
  expect(cli.stderr).toContain('ENOENT')
  const mcp = invoke('mindmem', ['mcp'], [
    { method: 'tools/call', params: { name: 'mindmem_status', arguments: { cwd } } },
    { method: 'ping' },
  ].map((v, id) => JSON.stringify({ jsonrpc: '2.0', id, ...v })).join('\n') + '\n')
  expect(mcp.status).toBe(0)
  expect(mcp.stderr).toContain('mindmem: config (ENOENT)')
  expect(mcp.stdout).not.toContain(marker)
  expect(mcp.stdout.trim().split('\n').map(s => JSON.parse(s))).toMatchObject([
    { id: 0, result: { isError: true } }, { id: 1, result: {} },
  ])
  expect(existsSync(join(home, '.mindmem'))).toBe(false)
})

it('keeps visible local notes when the optional vector cache cannot be read', async () => {
  const db = new DatabaseSync(':memory:')
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error(marker))
  try {
    const { initialize, change, read } = await import('../plugins/mindmem/store.ts')
    initialize(db)
    change(db, 'p', 'session', { action: 'set', key: 'atlas', quote: 'Atlas uses pnpm' }, Date.now())
    db.exec('CREATE TABLE note_vectors (project TEXT)')
    const notes = read(db, 'p', Date.now())
    expect(notes).toHaveLength(1)
    const options = { embedding: { url: 'https://example.invalid/' + marker, model: marker } }
    const recall = () => prepareRecall(db, 'p', 'atlas', notes, options, AbortSignal.timeout(5000))
    expect((await recall()).rows).toEqual(notes)
    expect(fetch).not.toHaveBeenCalled()
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('mindmem: vector cache'))
    expect((await prepareRecall(db, 'p', 'atlas', notes, options, AbortSignal.timeout(5000), () => false)).rows).toEqual([])
    db.exec("INSERT INTO paused VALUES ('p')")
    expect((await recall()).rows).toEqual([])
    db.exec('DELETE FROM paused')
    db.exec('DROP TABLE note_vectors')
    expect((await recall()).rows).toEqual(notes)
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('mindmem: embeddings'))
    expect(JSON.stringify(warning.mock.calls)).not.toContain(marker)
  } finally {
    warning.mockRestore()
    fetch.mockRestore()
    db.close()
  }
})

it('reports corrupt hook input and a missing source without exposing the prompt or creating a proposal', () => {
  const { home, config, cwd, invoke } = project()
  const bad = invoke('hook.mjs', ['claude'], '{"prompt":"' + marker + '",invalid}')
  expect(bad.status).toBe(0)
  expect(JSON.parse(bad.stdout)).toEqual({})
  expect(bad.stderr).toContain('mindmem: hook input (INVALID_DATA)')
  writeFileSync(config, JSON.stringify({ root: cwd, file: 'absent.py', line: 2, python: process.execPath,
    test: 'assert False', port: 1, model: marker }), { mode: 0o600 })
  const send = (event: string) => invoke('hook.mjs', ['codex'], JSON.stringify({
    cwd, session_id: 'test', hook_event_name: event, prompt: 'Fix the ' + marker + ' command', last_assistant_message: 'ok',
  }))
  const prompt = send('UserPromptSubmit')
  expect(JSON.parse(prompt.stdout)).toEqual({})
  expect(prompt.stderr).toContain('mindmem: learning (ENOENT)')
  const db = new DatabaseSync(join(home, '.mindmem', 'codex.sqlite'), { readOnly: true })
  try {
    expect(db.prepare('SELECT * FROM notes').all()).toEqual([])
    expect(db.prepare('SELECT * FROM turns').all()).toEqual([])
    expect(JSON.parse(send('Stop').stdout)).toEqual({})
    expect(db.prepare('SELECT * FROM notes').all()).toEqual([])
  } finally { db.close() }
})

it('only reports recognized categories even when the provider echoes credentials or forges an error code', async () => {
  const { warn } = await import('../plugins/mindmem/core/diagnostics.ts')
  const { ask } = await import('../plugins/mindmem/llm.ts')
  const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(marker, { status: 401 }))
  try {
    warn('learning', Object.assign(new Error(marker), { code: 'ENOENT\n' + marker, path: marker }))
    warn('learning', Object.assign(new Error(marker), { code: 'EACCES' }))
    const reply = await ask({ model: marker, url: 'https://example.invalid/' + marker, disableThinking: false },
      marker, { input: marker }, AbortSignal.timeout(2000))
    expect(reply).toEqual({})
    expect(log.mock.calls).toEqual([
      ['mindmem: learning (UNAVAILABLE)'], ['mindmem: learning (EACCES)'], ['mindmem: model (UNAVAILABLE)'],
    ])
  } finally {
    log.mockRestore()
    fetch.mockRestore()
  }
})

it('redacts a missing hook installation and refuses to run it', () => {
  const { home, invoke } = project()
  const launcher = join(home, 'hook.mjs')
  copyFileSync(resolve('plugins/mindmem/hook.mjs'), launcher)
  const result = invoke(launcher, ['codex'], '{}')
  expect(result.status).toBe(1)
  expect(result.stdout).toBe('')
  expect(result.stderr).toContain('mindmem: hook unavailable')
})

it('treats missing workspaces as stale and distinguishes expected manifest misses across clients', async () => {
  const { cwd, config } = project()
  const { detectStaleFiles, resolveSafeFileRefs } = await import('../src/post-turn.ts')
  const { detectWorkspaceStaleFiles, resolveWorkspaceFileRefs } = await import('../plugins/mindmem/core/policy.ts')
  const refs = [{ path: 'pnpm-lock.yaml', digest: '0'.repeat(64) }]
  const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    expect(await resolveSafeFileRefs(cwd, [refs[0]!.path])).toEqual([])
    expect(resolveWorkspaceFileRefs(cwd, [refs[0]!.path])).toEqual([])
    expect(log).not.toHaveBeenCalled()
    expect(await detectStaleFiles(config, refs)).toEqual(['pnpm-lock.yaml'])
    expect(log).toHaveBeenCalledWith('mindmem: workspace file (ENOENT)')
    log.mockClear()
    expect(detectWorkspaceStaleFiles(config, refs)).toEqual(['pnpm-lock.yaml'])
    expect(log.mock.calls).toEqual([['mindmem: workspace file (ENOENT)']])
  } finally { log.mockRestore() }
})

it('redacts invalid config bytes and keeps an existing config intact on add failure', () => {
  const { home, config, cwd, invoke } = project()
  writeFileSync(config, Buffer.from([0xff]), { mode: 0o600 })
  expect(() => loadClientConfig(config, cwd)).toThrow(/^Config unavailable \(INVALID_DATA\)$/)
  const raw = '{"' + marker + '": !}'
  mkdirSync(join(home, '.mindmem'))
  const path = join(home, '.mindmem', 'config.json')
  writeFileSync(path, raw, { mode: 0o600 })
  const result = invoke('mindmem', ['add'], '', true)
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('INVALID_DATA')
  expect(readFileSync(path, 'utf8')).toBe(raw)
})

it.skipIf(!process.env.MINDMEM_TEST_PYTHON)('skips an unreadable neighboring module without accepting a missing repair target', () => {
  const { cwd } = project()
  mkdirSync(join(cwd, 'app'))
  writeFileSync(join(cwd, 'app', 'main.py'), 'def action(): return other()')
  writeFileSync(join(cwd, 'app', marker + '.py'), 'def other(): return 1')
  const run = spawnSync(process.env.MINDMEM_TEST_PYTHON!, ['-IB', '-c', `
from pathlib import Path
from unittest.mock import patch
import runpy, sys
snippets = runpy.run_path(sys.argv[1])["snippets"]
original = Path.read_text
def read(path):
    if path.name == sys.argv[2]:
        raise PermissionError(str(path))
    return original(path)
with patch.object(Path, "read_text", read):
    assert snippets(Path.cwd(), "app/main.py", 1) == []
    try:
        snippets(Path.cwd(), "app/missing.py", 1)
    except FileNotFoundError:
        pass
    else:
        raise AssertionError("missing target accepted")
`, resolve('plugins/mindmem/runner/context.py'), marker + '.py'], { cwd, encoding: 'utf8', timeout: 5000 })
  expect(run.status).toBe(0)
  expect(run.stderr.trim()).toBe('mindmem: optional Python source unavailable')
})

it.each(['full', 'read-only'])('revalidates local notes when a vector write fails on a %s store', async mode => {
  const { initialize, change, read } = await import('../plugins/mindmem/store.ts')
  const { ensureNoteVectorsTable } = await import('../plugins/mindmem/embeddings.ts')
  const db = new DatabaseSync(':memory:')
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
    data: [0, 1].map(index => ({ index, embedding: Array(8192).fill(1) })),
  })))
  try {
    initialize(db)
    change(db, 'p', 's', { action: 'set', key: 'deploy', quote: 'Deploy with pnpm' }, Date.now())
    ensureNoteVectorsTable(db)
    if (mode === 'full') db.exec('PRAGMA max_page_count = 1')
    else db.exec('PRAGMA query_only = 1')
    const notes = read(db, 'p', Date.now())
    const options = { embedding: { url: 'https://example.invalid', model: 'test' } }
    const recall = (current?: () => boolean) => prepareRecall(db, 'p', 'deploy', notes, options, AbortSignal.timeout(5000), current)
    expect((await recall()).rows).toEqual(notes)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('mindmem: vector cache'))
    expect(db.prepare('SELECT * FROM note_vectors').all()).toEqual([])
    let checks = 0
    expect((await recall(() => ++checks === 1)).rows).toEqual([])
    expect(checks).toBe(2)
    expect(db.isTransaction).toBe(false)
    expect(read(db, 'p', Date.now())).toEqual(notes)
  } finally {
    fetch.mockRestore()
    warn.mockRestore()
    db.close()
  }
})

it('closes rejected model and embedding responses even when stream cancellation fails', async () => {
  const { ask } = await import('../plugins/mindmem/llm.ts')
  const { encodeTexts } = await import('../plugins/mindmem/embeddings.ts')
  const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const cancel = vi.fn(() => { throw Error(marker) })
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    new Response(new ReadableStream({ cancel }), { status: 401 }))
  try {
    const endpoint = { url: 'https://example.invalid', model: 'test', disableThinking: false }
    const budget = AbortSignal.timeout(5000)
    expect(await ask(endpoint, 'test', {}, budget)).toEqual({})
    expect(await encodeTexts(endpoint, ['test'], budget)).toBeUndefined()
    expect(cancel).toHaveBeenCalledTimes(2)
    expect(log).toHaveBeenCalledWith(expect.stringContaining('response cleanup'))
    expect(JSON.stringify(log.mock.calls)).not.toContain(marker)
  } finally {
    log.mockRestore()
    fetch.mockRestore()
  }
})

it('keeps damaged references manageable but excludes them from automatic recall', async () => {
  const { change, initialize, read, readPool, format } = await import('../plugins/mindmem/store.ts')
  const db = new DatabaseSync(':memory:')
  const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    initialize(db)
    const request = { action: 'set', key: 'atlas', quote: 'Use pnpm' } as const
    change(db, 'p', 's', request, Date.now())
    for (const damaged of ['{broken', JSON.stringify([{ path: marker, digest: 'bad' }])]) {
      log.mockClear()
      db.prepare('INSERT OR REPLACE INTO note_refs VALUES (?, ?, ?)').run('p', request.key, damaged)
      const notes = read(db, 'p', Date.now())
      expect(notes).toHaveLength(1)
      expect(format(notes, true)).toBe('')
      expect(format(notes, false)).toContain('"unverified":"fileRefs"')
      expect(readPool(db, 'p', Date.now())).toEqual([])
      expect(change(db, 'p', 's', request, Date.now(), true)).toContain('Protected')
      expect(log).toHaveBeenCalledWith('mindmem: file references (INVALID_DATA)')
      expect(JSON.stringify(log.mock.calls)).not.toContain(marker)
    }
    expect(change(db, 'p', 's', { action: 'forget', key: 'atlas' }, Date.now())).toContain('Removed')
  } finally {
    log.mockRestore()
    db.close()
  }
})

it('distinguishes an unsafe database from an unused store for audit and export', () => {
  const { home, invoke } = project()
  const run = (command: string) => invoke('mindmem', [command, '--client', 'codex'], '', true)
  expect(run('audit').status).toBe(0)
  mkdirSync(join(home, '.mindmem', 'codex.sqlite'), { recursive: true })
  for (const command of ['audit', 'export']) {
    const result = run(command)
    expect(result.stdout).toBe('')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('UNSAFE_FILE')
  }
})
