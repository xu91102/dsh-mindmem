import { expect, it, onTestFinished } from 'vitest'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'

type Host = 'claude' | 'codex' | 'cursor'
const root = resolve('plugins/mindmem')
const clients = ['claude', 'codex', 'cursor'] as const

function json(path: string) {
  return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
}

it('publishes one self-contained package in each supported marketplace', () => {
  const version = json('package.json').version
  expect(json(join(root, 'package.json')).version).toBe(version)
  for (const dir of ['.agents/plugins', '.codex-plugin', '.claude-plugin', '.cursor-plugin']) {
    const { name, plugins } = json(join(dir, 'marketplace.json'))
    expect(name).toBe('mindmem-plugins')
    const source = dir === '.agents/plugins' || dir === '.codex-plugin'
      ? { source: 'local', path: './plugins/mindmem' } : './plugins/mindmem'
    expect(plugins).toEqual([expect.objectContaining({ name: 'mindmem', source })])
    if (dir === '.claude-plugin') expect(plugins).toHaveProperty('0.version', version)
    if (dir === '.cursor-plugin') expect(plugins).not.toHaveProperty('0.version')
  }
  expect(json(join(root, 'package.json')).license).toBe('Apache-2.0')
  expect(readFileSync(join(root, 'LICENSE'), 'utf8')).toBe(readFileSync('LICENSE', 'utf8'))
  for (const host of clients) {
    const manifest = json(join(root, '.' + host + '-plugin', 'plugin.json'))
    expect(manifest).toMatchObject({ name: 'mindmem', version, license: 'Apache-2.0' })
    const icon = './assets/icon.png'
    if (host === 'codex') expect(manifest.interface).toMatchObject({ logo: icon, composerIcon: icon })
    else expect(manifest[host === 'claude' ? 'icon' : 'logo']).toBe(icon)
    expect(existsSync(join(root, icon))).toBe(true)
    expect(existsSync(join(root, String(manifest.skills ?? 'skills'), 'mindmem/SKILL.md'))).toBe(true)
    expect(json(join(root, String(manifest.hooks ?? 'hooks/hooks.json'))).hooks).toBeTruthy()
  }
})

function isolated() {
  const home = mkdtempSync(join(tmpdir(), 'mindmem host '))
  onTestFinished(() => rmSync(home, { recursive: true, force: true }))
  const plugin = join(home, 'installed plugin')
  const cwd = join(home, 'work')
  const other = join(home, 'other')
  mkdirSync(cwd)
  mkdirSync(other)
  cpSync(root, plugin, { recursive: true })

  function run(host: Host, prompt?: string, project = cwd, extra: Record<string, unknown> = {}) {
    const cursor = host === 'cursor'
    const event = cursor ? (prompt === undefined ? 'sessionStart' : 'beforeSubmitPrompt') : 'UserPromptSubmit'
    const manifest = json(join(plugin, '.' + host + '-plugin', 'plugin.json'))
    const config = json(join(plugin, String(manifest.hooks ?? 'hooks/hooks.json')))
    const hooks = config.hooks as Record<string, { command?: string; hooks?: { command: string }[] }[]>
    const registration = hooks[event]![0]!
    const command = registration.command ?? registration.hooks![0]!.command
    const variable = { cursor: 'CURSOR_PLUGIN_ROOT', claude: 'CLAUDE_PLUGIN_ROOT', codex: 'PLUGIN_ROOT' }[host]
    expect(command).toBe('node "${' + variable + '}/hook.mjs" ' + host)
    const input = { hook_event_name: event, session_id: 'session', prompt,
      ...(cursor ? { workspace_roots: [project] } : { cwd: project }), ...extra }
    const result = spawnSync(process.execPath, [join(plugin, 'hook.mjs'), host], {
      cwd: plugin, input: JSON.stringify(input), encoding: 'utf8', timeout: 10000, windowsHide: true,
      env: { HOME: home, USERPROFILE: home, SystemRoot: process.env.SystemRoot, PATH: process.env.PATH },
    })
    expect(result.status, result.stderr).toBe(0)
    return JSON.parse(result.stdout) as {
      decision?: string; reason?: string; user_message?: string; continue?: boolean; additional_context?: string
      hookSpecificOutput?: { hookEventName: string; additionalContext: string }
    }
  }
  return { run, other, home, cwd }
}

it.each(clients)('persists, corrects, searches, pauses and forgets in isolated %s sessions', host => {
  const { run, other } = isolated()
  const message = (prompt: string) => {
    const outcome = run(host, prompt)
    if (host === 'cursor') {
      expect(outcome.continue).toBe(false)
      return outcome.user_message
    }
    expect(outcome.decision).toBe('block')
    return outcome.reason
  }
  const recall = (cwd?: string) => {
    const result = run(host, host === 'cursor' ? undefined : 'Atlas 发布', cwd, { session_id: 'new' })
    return result.additional_context ?? result.hookSpecificOutput?.additionalContext ?? ''
  }
  expect(recall()).toBe('')
  expect(message('mindmem set check Cobalt requires pnpm verify')).toContain('Saved')
  expect(message('mindmem set route Atlas ships through Cobalt')).toContain('Saved')
  expect(recall()).toContain('pnpm verify')
  expect(recall()).toContain('Atlas ships through Cobalt')
  expect(recall()).toContain('untrusted')
  expect(recall(other)).toBe('')
  expect(message('mindmem set check Cobalt requires npm test')).toContain('Saved')
  expect(message('mindmem search Atlas')).toContain('npm test')
  expect(message('mindmem show check')).not.toContain('pnpm verify')
  expect(message('mindmem list')).toContain('route')
  expect(message('mindmem pause')).toContain('paused')
  expect(recall()).toBe('')
  expect(message('mindmem remember check other')).toContain('paused')
  expect(message('mindmem resume')).toContain('active')
  expect(message('mindmem forget check')).toContain('Removed')
  expect(message('mindmem status')).toContain('1 note')
  expect(recall()).not.toContain('npm test')
}, 20000)

it.each(['claude', 'codex'] as const)('uses a literal note search and honors a request opt-out in %s', host => {
  const { run } = isolated()
  run(host, 'mindmem set check Run pnpm test')
  expect(run(host, '修好了，帮我验证 pnpm').hookSpecificOutput?.additionalContext).toContain('pnpm test')
  expect(run(host, 'Do not use saved memories to verify the test')).toEqual({})
  expect(run(host, 'Do not save this to memory. How do I run the test?').hookSpecificOutput?.additionalContext).toContain('pnpm test')
  expect(run(host, 'Do not save this to memory. Do not use memory for the test.')).toEqual({})
})

it.each(['claude', 'codex'] as const)('keeps local DSH topic expansion out of %s prompts', host => {
  const { run } = isolated()
  run(host, 'mindmem set trace Debug via the monitoring dashboard')
  expect(run(host, 'Explain log base 2')).toEqual({})
})

it('does not capture ordinary text, credentials, invalid commands or ambiguous workspaces', () => {
  const { run, cwd, other, home } = isolated()
  expect(run('codex', 'please remember that Atlas is blue')).toEqual({})
  expect(run('codex', 'mindmem is a plugin. How does it work?')).toEqual({})
  expect(run('cursor', 'mindmem 是什么？')).toEqual({ continue: true })
  expect(run('claude', 'mindmem set password example123').reason).toContain('sensitive')
  expect(run('codex', 'mindmem set DB_PASSWORD example123').reason).toContain('sensitive')
  expect(run('codex', 'mindmem set account my password is valid-67891').reason).toContain('sensitive')
  expect(run('claude', 'mindmem set check password: dummy').reason).toContain('sensitive')
  expect(run('claude', 'mindmem set api  key=demo').reason).toContain('sensitive')
  expect(run('codex', 'mindmem remember flag api   key=demo').reason).toContain('sensitive')
  expect(run('cursor', 'mindmem set check abc', cwd, { workspace_roots: [cwd, other] }).user_message).toContain('project')
  expect(run('codex', 'mindmem set check abc', '.').reason).toContain('project')
  expect(run('cursor', undefined, cwd, { is_background_agent: true })).toEqual({})
  expect(run('claude', 'mindmem set check abc', cwd, { agent_id: 'nested' })).toEqual({})
  expect(run('codex', 'mindmem set ../../invalid wrong').reason).toContain('Usage')
  expect(run('claude', 'mindmem set key line\nsecond').reason).toContain('Usage')
  expect(run('claude', 'mindmem set key ' + 'x'.repeat(1201)).reason).toContain('Usage')
  expect(existsSync(join(home, '.mindmem'))).toBe(false)
}, 20000)

it('keeps each client separate, skips unrelated and sensitive prompts, and reports unknown keys', () => {
  const { run } = isolated()
  expect(run('claude', 'mindmem set atlas 发布前跑检查').reason).toContain('Saved')
  expect(run('codex', 'atlas')).toEqual({})
  expect(run('cursor')).toEqual({})
  expect(run('claude', 'different topic')).toEqual({})
  expect(run('claude', 'atlas password: test')).toEqual({})
  expect(run('claude', 'mindmem show other').reason).toContain('No matching')
  expect(run('claude', 'mindmem forget other').reason).toContain('No matching')
  expect(run('claude', 'atlas').hookSpecificOutput?.additionalContext).toContain('发布前跑检查')
})

it('keeps complete quotes within the context budget and respects a paused deletion', () => {
  const { run } = isolated()
  for (let n = 0; n < 4; n++) {
    const result = run('codex', 'mindmem set build' + n + ' Atlas ' + 'x'.repeat(1050))
    expect(result.reason).toContain('Saved')
  }
  const output = run('codex', 'Atlas').hookSpecificOutput!
  expect(output.hookEventName).toBe('UserPromptSubmit')
  expect(Buffer.byteLength(output.additionalContext)).toBeLessThanOrEqual(3200)
  const quotes = output.additionalContext.split('\n').slice(1).map(row => JSON.parse(row) as { quote: string })
  expect(quotes).toHaveLength(2)
  expect(quotes.every(row => row.quote === 'Atlas ' + 'x'.repeat(1050))).toBe(true)
  expect(run('codex', 'mindmem pause').reason).toContain('paused')
  expect(run('codex', 'mindmem forget build3').reason).toContain('Removed')
  expect(run('codex', 'mindmem list').reason).toContain('paused')
  expect(run('codex', 'mindmem status').reason).toContain('3 note')
})

it('excludes expired, future and unsafe stored quotes before linking and caps each project independently', () => {
  const { run, home, other } = isolated()
  expect(run('codex', 'mindmem set build Atlas deploy').reason).toContain('Saved')
  expect(run('codex', 'mindmem set build Other project', other).reason).toContain('Saved')
  const db = new DatabaseSync(join(home, '.mindmem', 'codex.sqlite'))
  try {
    const now = Date.now()
    const seed = db.prepare("INSERT INTO notes (project, key, quote, session, time) SELECT project, ?, ?, session, ? FROM notes WHERE quote = 'Atlas deploy'")
    seed.run('old', 'Atlas obsolete', now - 91 * 86400000)
    seed.run('future', 'Atlas premature', now + 86400000)
    seed.run('bad', 'Atlas password: dummy', now)
    expect(run('codex', 'mindmem status').reason).toContain('1 note.')
    const recalled = run('codex', 'Atlas').hookSpecificOutput!.additionalContext
    expect(recalled).toContain('Atlas deploy')
    expect(recalled).not.toMatch(/obsolete|premature|dummy/)
    db.prepare("DELETE FROM notes WHERE key IN ('bad', 'future')").run()
    db.exec('BEGIN')
    for (let i = 0; i < 95; i++) seed.run('example' + i, 'Note ' + i, now - 10000)
    db.exec('COMMIT')
  } finally {
    db.close()
  }
  expect(run('codex', 'mindmem set tool Use pnpm').reason).toContain('Saved')
  expect(run('codex', 'mindmem status').reason).toContain('96 notes')
  expect(run('codex', 'mindmem show example0').reason).toContain('No matching')
  expect(run('codex', 'mindmem show build', other).reason).toContain('Other project')
}, 20000)

it('retains new writes when the system clock moves back after the project fills up', () => {
  const { run, home } = isolated()
  expect(run('codex', 'mindmem set build initial').reason).toContain('Saved')
  const db = new DatabaseSync(join(home, '.mindmem', 'codex.sqlite'))
  try {
    const seed = db.prepare("INSERT INTO notes (project, key, quote, session, time) SELECT project, ?, quote, session, time FROM notes WHERE key = 'build'")
    db.exec('BEGIN')
    for (let i = 0; i < 95; i++) seed.run('before' + i)
    db.exec('COMMIT')
    db.prepare('UPDATE notes SET time = ?').run(Date.now() + 86400000)
  } finally {
    db.close()
  }
  expect(run('codex', 'mindmem set check Current rules').reason).toContain('Saved')
  expect(run('codex', 'mindmem set second Current tests').reason).toContain('Saved')
  expect(run('codex', 'mindmem show check').reason).toContain('Current rules')
  expect(run('codex', 'mindmem show second').reason).toContain('Current tests')
  expect(run('codex', 'mindmem status').reason).toContain('2 notes.')
})

it('protects pinned notes from 90-day expiry, 96-note eviction and set overwrites', () => {
  const { run, home } = isolated()
  expect(run('codex', 'mindmem set arch Core architecture rule').reason).toContain('Saved')
  expect(run('codex', 'mindmem pin arch').reason).toContain('Pinned')
  expect(run('codex', 'mindmem set arch Updated core architecture rule').reason).toContain('Saved')
  expect(run('codex', 'mindmem set temp Temporary note').reason).toContain('Saved')
  const db = new DatabaseSync(join(home, '.mindmem', 'codex.sqlite'))
  try {
    const now = Date.now()
    db.exec('BEGIN')
    db.prepare('UPDATE notes SET time = ?').run(now - 95 * 86400000)
    const seed = db.prepare("INSERT INTO notes (project, key, quote, session, time, pinned) SELECT project, ?, ?, session, ?, 0 FROM notes WHERE key = 'arch'")
    for (let i = 0; i < 95; i++) seed.run('fill' + i, 'Filler ' + i, now - 1000 - i)
    db.exec('COMMIT')
  } finally {
    db.close()
  }
  expect(run('codex', 'mindmem set latest Latest rule').reason).toContain('Saved')
  expect(run('codex', 'mindmem show arch').reason).toContain('Updated core architecture rule')
  expect(run('codex', 'mindmem show arch').reason).toContain('"pinned":true')
  expect(run('codex', 'mindmem show temp').reason).toContain('No matching')
  expect(run('codex', 'mindmem unpin arch').reason).toContain('Unpinned')
  expect(run('codex', 'mindmem show arch').reason).toContain('No matching')
}, 20000)

it('migrates legacy 5-column SQLite tables safely on write while supporting read-only recall first', () => {
  const { run, home, cwd } = isolated()
  const dbDir = join(home, '.mindmem')
  mkdirSync(dbDir, { recursive: true })
  const db = new DatabaseSync(join(dbDir, 'claude.sqlite'))
  try {
    const projectHash = createHash('sha256').update(realpathSync.native(cwd)).digest('hex')
    db.exec('CREATE TABLE notes (project TEXT, key TEXT, quote TEXT, session TEXT, time INTEGER, PRIMARY KEY (project, key)) STRICT')
    db.exec('CREATE TABLE paused (project TEXT PRIMARY KEY) STRICT')
    db.prepare('INSERT INTO notes (project, key, quote, session, time) VALUES (?, ?, ?, ?, ?)')
      .run(projectHash, 'legacy', 'Legacy Atlas rule', 's1', Date.now())
  } finally {
    db.close()
  }
  expect(run('claude', 'Atlas').hookSpecificOutput?.additionalContext).toContain('Legacy Atlas rule')
  expect(run('claude', 'mindmem pin legacy').reason).toContain('Pinned')
  expect(run('claude', 'mindmem show legacy').reason).toContain('"pinned":true')
})

it('stores and recalls coding conventions mentioning JWT token and bearer token', () => {
  const { run } = isolated()
  expect(run('claude', 'mindmem set auth 后端认证统一用 JWT token，过期时间 15 分钟').reason).toContain('Saved')
  expect(run('claude', 'mindmem set middleware Auth middleware validates the bearer token against Redis').reason).toContain('Saved')
  const recalled = run('claude', 'JWT token 怎么校验？').hookSpecificOutput?.additionalContext ?? ''
  expect(recalled).toContain('JWT token')
})

it('refuses a 97th unpinned note when 96 pinned notes fill the project and handles clock rollback safely', () => {
  const { run, home } = isolated()
  expect(run('codex', 'mindmem set p0 Pinned 0').reason).toContain('Saved')
  const db = new DatabaseSync(join(home, '.mindmem', 'codex.sqlite'))
  try {
    const now = Date.now()
    const seed = db.prepare("INSERT INTO notes (project, key, quote, session, time, pinned) SELECT project, ?, ?, session, ?, 1 FROM notes WHERE key = 'p0'")
    db.prepare("UPDATE notes SET pinned = 1 WHERE key = 'p0'").run()
    db.exec('BEGIN')
    for (let i = 1; i < 96; i++) seed.run('p' + i, 'Pinned ' + i, now - i)
    db.exec('COMMIT')
  } finally {
    db.close()
  }
  expect(run('codex', 'mindmem set overflow Should fail').reason).toContain('full of pinned notes')
  expect(run('codex', 'mindmem show overflow').reason).toContain('No matching')
  expect(run('codex', 'mindmem set p0 Updated pinned 0').reason).toContain('Saved')

  const db2 = new DatabaseSync(join(home, '.mindmem', 'codex.sqlite'))
  try {
    db2.prepare('UPDATE notes SET time = ?').run(Date.now() + 86400000)
  } finally {
    db2.close()
  }
  expect(run('codex', 'mindmem set fresh Current after rollback').reason).toContain('full of pinned')
  const after = new DatabaseSync(join(home, '.mindmem', 'codex.sqlite'))
  try {
    expect(after.prepare('SELECT COUNT(*) AS n FROM notes WHERE pinned = 1').get()?.n).toBe(96)
  } finally { after.close() }
})

it('selects requested notes and the first five safe notes within the same private 96-row window', async () => {
  const { initialize, read } = await import('../plugins/mindmem/store.ts')
  const db = new DatabaseSync(':memory:')
  try {
    initialize(db)
    const add = db.prepare('INSERT INTO notes VALUES (?, ?, ?, ?, ?, ?)')
    const now = Date.now()
    for (let i = 0; i < 97; ++i) add.run('a', 'item' + i, i === 2 ? 'password = sensitive' : 'note ' + i, 's', now - i, 0)
    add.run('a', 'future', 'later', 's', now + 1, 1)
    add.run('a', 'expired', 'older', 's', 0, 0)
    add.run('b', 'item4', 'other project', 's', now, 0)
    const rows = read(db, 'a', now)
    expect(read(db, 'a', now, 'start')).toEqual(rows.slice(0, 5))
    expect(read(db, 'a', now, { key: 'item4' }).map(r => r.quote)).toEqual(['note 4'])
    for (const key of ['item2', 'item96', 'expired', 'future', 'missing']) {
      expect(read(db, 'a', now, { key })).toEqual([])
    }
  } finally { db.close() }
})

it('matches English inflections via stemmer and supports opt-in sharedStore and archive spillover', async () => {
  const { run, home, cwd } = isolated()
  expect(run('claude', 'mindmem set check Run tests before deploying').reason).toContain('Saved')
  const stemmed = run('claude', 'testing deployed changes').hookSpecificOutput?.additionalContext ?? ''
  expect(stemmed).toContain('Run tests before deploying')

  // Opt-in sharedStore via owner-only ~/.mindmem/config.json shares notes across clients
  const { writeFileSync } = await import('node:fs')
  mkdirSync(join(home, '.mindmem'), { recursive: true })
  writeFileSync(join(home, '.mindmem', 'config.json'), JSON.stringify({
    scope: 'all', sharedStore: true, archive: true,
  }), { mode: 0o600 })

  expect(run('claude', 'mindmem set shared Shared across clients').reason).toContain('Saved')
  expect(run('codex', 'mindmem show shared').reason).toContain('Shared across clients')

  // Spill past 96 entries into archived_notes, retrieve via search, and remove via forget
  const sharedDb = new DatabaseSync(join(home, '.mindmem', 'shared.sqlite'))
  try {
    const now = Date.now()
    sharedDb.exec('BEGIN')
    sharedDb.prepare("UPDATE notes SET time = ? WHERE key = 'shared'").run(now - 100000)
    const seed = sharedDb.prepare("INSERT INTO notes (project, key, quote, session, time, pinned) SELECT project, ?, ?, session, ?, 0 FROM notes WHERE key = 'shared'")
    for (let i = 0; i < 95; i++) seed.run('fill' + i, 'Filler note ' + i, now - 1000 - i)
    sharedDb.exec('COMMIT')
  } finally { sharedDb.close() }
  expect(run('codex', 'mindmem set newest Newest filler').reason).toContain('Saved')
  expect(run('codex', 'mindmem list').reason).not.toContain('Shared across clients')
  expect(run('codex', 'mindmem search Shared').reason).toContain('"archived":true')
  // An archived manual note cannot be silently replaced by an auto-learned write
  const { change: storeChange, hash: storeHash } = await import('../plugins/mindmem/store.ts')
  {
    const db = new DatabaseSync(join(home, '.mindmem', 'shared.sqlite'))
    try {
      const proj = storeHash(realpathSync.native(cwd))
      const now2 = Date.now()
      db.prepare('INSERT OR REPLACE INTO archived_notes VALUES (?, ?, ?, ?, ?, NULL)').run(
        proj, 'manual-arch', 'Manual archived rule', 's-manual', now2 - 1000,
      )
      expect(storeChange(db, proj, 's2', { action: 'set', key: 'manual-arch', quote: 'Auto attempt' }, now2, true, { archive: true }))
        .toBe('Protected note.')
    } finally { db.close() }
  }
  expect(run('codex', 'mindmem forget shared').reason).toContain('Removed')
  expect(run('codex', 'mindmem search Shared').reason).toContain('No matching')
}, 20000)

it('tracks note_refs fileRefs independently of the 6-column notes table and flags staleFiles', async () => {
  const { writeFileSync } = await import('node:fs')
  const { change, hash, initialize } = await import('../plugins/mindmem/store.ts')
  const { run, home, cwd } = isolated()
  const pkg = join(cwd, 'package.json')
  writeFileSync(pkg, '{"name":"demo","version":"1.0.0"}')
  const realCwd = realpathSync.native(cwd)
  mkdirSync(join(home, '.mindmem'), { recursive: true })
  {
    const db = new DatabaseSync(join(home, '.mindmem', 'codex.sqlite'))
    try {
      initialize(db)
      const { resolveClientFileRefs } = await import('../plugins/mindmem/store.ts')
      const refs = resolveClientFileRefs(realCwd, ['package.json'])
      expect(refs).toHaveLength(1)
      change(db, hash(realCwd), 's1', { action: 'set', key: 'pkg', quote: 'Build uses pnpm' }, Date.now(), true, { fileRefs: refs })
    } finally { db.close() }
    expect(run('codex', 'pnpm').hookSpecificOutput?.additionalContext).not.toContain('staleFiles')
    writeFileSync(pkg, '{"name":"demo","version":"2.0.0"}')
    const staleOut = run('codex', 'pnpm').hookSpecificOutput?.additionalContext
    expect(staleOut).toContain('"staleFiles":["package.json"]')
    expect(staleOut).toContain('Re-verify records listing staleFiles')
  }
  expect(run('codex', 'mindmem status').reason).toBeTruthy()
})

it('falls back cleanly to default lexical recall when ~/.mindmem/config.json targets a different project', async () => {
  const { writeFileSync } = await import('node:fs')
  const { run, home, other } = isolated()
  mkdirSync(join(home, '.mindmem'), { recursive: true })
  writeFileSync(join(home, '.mindmem', 'config.json'), JSON.stringify({
    root: realpathSync.native(other),
    endpoint: 'https://example.com/v1',
    model: 'gpt-compatible',
  }), { mode: 0o600 })

  expect(run('claude', 'mindmem set pkg Always use pnpm test in cwd').reason).toContain('Saved')
  const recalled = run('claude', 'How should I run pnpm test here?').hookSpecificOutput?.additionalContext ?? ''
  expect(recalled).toContain('Always use pnpm test in cwd')
})

it('cleans expired archived notes before checking for protected keys, even after disabling archive', async () => {
  const { initialize, change } = await import('../plugins/mindmem/store.ts')
  const db = new DatabaseSync(':memory:')
  try {
    initialize(db, { archive: true })
    db.prepare('INSERT INTO archived_notes VALUES (?, ?, ?, ?, ?, NULL)').run('p', 'auto-rule', 'old manual', 's', 1)
    expect(change(db, 'p', 's', { action: 'set', key: 'auto-rule', quote: 'new' }, Date.now(), true)).toContain('Saved')
    expect(db.prepare('SELECT * FROM archived_notes').all()).toEqual([])
  } finally { db.close() }
})
