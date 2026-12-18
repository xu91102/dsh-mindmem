/** Terminal setup, multi-project management, diagnostics, audit/export, and MCP launcher. */
import { execFile } from 'node:child_process'
import { linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { failureCode, warn } from './core/diagnostics.ts'
import { root } from './layout.ts'
import { formatAudit, formatExport, parseStoreTarget } from './audit.ts'
import { defaultConfigPath, loadClientConfig, validKeyEnv } from './config.ts'
import { isOwnerOnlyDir, outside, readOwnerFile } from './core/policy.ts'
import { encodeTexts } from './embeddings.ts'
import { sensitive } from './sensitive.ts'

const usage = [
  'mindmem init [--local] [--all] [--shared] [--archive]   Create ~/.mindmem/config.json (0600) for this directory.',
  'mindmem add [--all] [--shared] [--archive]              Add the current directory or flags to ~/.mindmem/config.json.',
  'mindmem doctor [--offline]                              Test SQLite, bundled hooks, and configured model/embedding endpoints.',
  'mindmem audit [--json] [--client claude|codex|cursor|shared]           Inspect stored notes and staleFiles.',
  'mindmem export [--format md|json] [--pinned] [--client ...]            Export active rules for review.',
  'mindmem mcp [--shared | --client claude|codex|cursor]                  Run the zero-dependency stdio MCP server.',
].join('\n')

async function answers() {
  const lines = createInterface({ input: process.stdin, terminal: false, crlfDelay: Infinity })
  const input = lines[Symbol.asyncIterator]()
  async function prompt(label: string) {
    process.stdout.write(label)
    const next = await input.next()
    if (next.done) throw Error('Setup cancelled.')
    return next.value.trim()
  }
  try {
    const endpoint = await prompt('OpenAI-compatible endpoint without credentials [Enter for local only] > ')
    if (!endpoint) return {}
    const url = new URL(endpoint)
    if (url.search || url.username || url.password || sensitive(endpoint)) throw Error('Unsafe endpoint')
    const model = await prompt('Model name > ')
    if (!model || sensitive(model)) throw Error('Invalid model')
    const key = await prompt('API key environment variable name only [Enter for none] > ')
    if (key && !validKeyEnv(key)) throw Error('Invalid variable name')
    return { endpoint, model, ...(key ? { apiKeyEnv: key } : {}) }
  } finally {
    lines.close()
  }
}

function parseFlags(args: string[], allowed: readonly string[]) {
  const flags = new Set<string>()
  for (const arg of args) {
    if (!allowed.includes(arg)) return undefined
    flags.add(arg)
  }
  return flags
}

function ensureSafeConfigDir(cwd: string, path: string): boolean {
  if (process.env.MINDMEM_AGENT_PROFILE || process.env.MINDMEM_CONFIG) {
    console.error('FAIL Unset MINDMEM_AGENT_PROFILE and MINDMEM_CONFIG to manage the default file.')
    return false
  }
  if (!outside(cwd, path)) {
    console.error('FAIL Run this command from a project outside ~/.mindmem, not your home directory.')
    return false
  }
  return true
}

class UnsafeDirectory extends Error {}

function writeAtomicConfig(cwd: string, path: string, body: Record<string, unknown>, overwrite: boolean) {
  const folder = dirname(path)
  mkdirSync(folder, { recursive: true, ...(process.platform !== 'win32' ? { mode: 0o700 } : {}) })
  const stat = lstatSync(folder)
  if (!isOwnerOnlyDir(stat)) {
    throw new UnsafeDirectory()
  }
  const scratch = mkdtempSync(join(folder, '.init-'))
  try {
    const temp = join(scratch, 'config.json')
    writeFileSync(temp, JSON.stringify(body, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
    loadClientConfig(temp, cwd)
    if (overwrite) renameSync(temp, path)
    else linkSync(temp, path)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

async function init(cwd: string, flags: Set<string>) {
  const path = defaultConfigPath()
  if (!ensureSafeConfigDir(cwd, path)) return 1
  if (lstatSync(path, { throwIfNoEntry: false })) {
    console.error('FAIL ~/.mindmem/config.json already exists. Nothing was replaced. Run mindmem add or mindmem doctor.')
    return 1
  }
  const settings = flags.has('--local') ? {} : await answers()
  const payload: Record<string, unknown> = {
    ...(flags.has('--all') ? { scope: 'all' } : { root: cwd }),
    ...settings,
    ...(flags.has('--shared') ? { sharedStore: true } : {}),
    ...(flags.has('--archive') ? { archive: true } : {}),
  }
  try {
    writeAtomicConfig(cwd, path, payload, false)
  } catch (error) {
    if (error instanceof UnsafeDirectory) {
      console.error('FAIL Expected an owned, non-symlink ~/.mindmem directory without group or public write access.')
      return 1
    }
    throw error
  }
  console.log('OK ~/.mindmem/config.json (0600) initialized. Run mindmem doctor.')
  return 0
}

function addProject(cwd: string, flags: Set<string>) {
  const path = defaultConfigPath()
  if (!ensureSafeConfigDir(cwd, path)) return 1
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) {
    console.error('FAIL ~/.mindmem/config.json does not exist. Run mindmem init first.')
    return 1
  }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink > 1) {
    console.error('FAIL Refused unsafe or multi-linked config file.')
    return 1
  }
  const raw: unknown = JSON.parse(readOwnerFile(path, 32768))
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    console.error('FAIL Invalid config object.')
    return 1
  }
  const next = { ...(raw as Record<string, unknown>) }
  const hasRepair = ['file', 'python', 'line', 'test', 'learnFrom'].some(k => next[k] !== undefined)
  if (hasRepair && (flags.has('--all') || next.root !== cwd)) {
    console.error('FAIL Repair profiles are scoped to a single root.')
    return 1
  }
  if (flags.has('--all')) {
    delete next.root
    delete next.projects
    next.scope = 'all'
  } else if (next.scope === 'all') {
    // Already enabled for all repositories.
  } else if (typeof next.root === 'string') {
    if (next.root !== cwd) {
      const prior = next.root
      delete next.root
      next.projects = [prior, cwd]
    }
  } else if (Array.isArray(next.projects)) {
    const list = next.projects.filter((p): p is string => typeof p === 'string')
    if (!list.includes(cwd)) {
      if (list.length >= 32) {
        console.error('FAIL Project list already has 32 repositories. Switch to mindmem add --all.')
        return 1
      }
      next.projects = [...list, cwd]
    }
  } else {
    console.error('FAIL Invalid memory config scope.')
    return 1
  }
  if (flags.has('--shared')) next.sharedStore = true
  if (flags.has('--archive')) next.archive = true
  writeAtomicConfig(cwd, path, next, true)
  console.log('OK Updated ~/.mindmem/config.json for ' + cwd)
  return 0
}

const hosts = {
  claude: ['CLAUDE_PLUGIN_ROOT', 'hooks/hooks.json'],
  codex: ['PLUGIN_ROOT', 'hooks/codex.json'],
  cursor: ['CURSOR_PLUGIN_ROOT', 'hooks/cursor.json'],
} as const
type Host = keyof typeof hosts

/** Check the registered command without passing manifest data to a shell. */
async function probeHook(host: Host, home: string) {
  const [variable, hookPath] = hosts[host]
  const manifest = JSON.parse(readFileSync(join(root, '.' + host + '-plugin', 'plugin.json'), 'utf8'))
  if ((manifest.hooks ?? './hooks/hooks.json') !== './' + hookPath) throw Error('Hook path')
  const { hooks, version } = JSON.parse(readFileSync(join(root, hookPath), 'utf8'))
  const cursor = host === 'cursor'
  if (cursor && version !== 1) throw Error('Hook version')
  const submit = cursor ? 'beforeSubmitPrompt' : 'UserPromptSubmit'
  const second = cursor ? 'sessionStart' : 'Stop'
  for (const event of [submit, second]) {
    const entry = hooks[event][0]
    const action = cursor ? entry : entry.hooks[0]
    if (!cursor && action.type !== 'command') throw Error('Hook type')
    if (action.command !== 'node "${' + variable + '}/hook.mjs" ' + host) throw Error('Hook command')
  }
  const event = (hook_event_name: string, prompt?: string) => new Promise<string>((resolve, reject) => {
    const child = execFile(process.execPath, [join(root, 'hook.mjs'), host], {
      timeout: 4000, cwd: home, maxBuffer: 16384,
      env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home, SystemRoot: process.env.SystemRoot },
    }, (error, stdout) => error ? reject(error) : resolve(stdout))
    child.stdin!.on('error', reject)
    child.stdin!.end(JSON.stringify({ hook_event_name, prompt, session_id: 'probe', cwd: home, workspace_roots: [home] }))
  })
  const saved = JSON.parse(await event(submit, 'mindmem set probe Check cobalt connectivity'))
  if (!(cursor ? saved.user_message : saved.reason)?.includes('Saved probe')) throw Error('Write failed')
  const result = JSON.parse(cursor ? await event(second) : await event(submit, 'Check cobalt connectivity'))
  const text = cursor ? result.additional_context : result.hookSpecificOutput?.additionalContext
  if (!text?.includes('Check cobalt connectivity')) throw Error('Recall failed')
  if (!cursor && Object.keys(JSON.parse(await event(second))).length) throw Error('Stop failed')
}

async function doctor(cwd: string, offline: boolean) {
  let failed = false
  const fail = (message: string) => {
    failed = true
    console.error('FAIL ' + message)
  }
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'mindmem-doctor-')))
  try {
    await Promise.all((Object.keys(hosts) as Host[]).map(async host => {
      try {
        await probeHook(host, home)
        console.log('OK ' + host + ' bundled hooks')
      } catch (error) { fail(host + ' hooks. Check the plugin files and Node.js installation. (' + failureCode(error) + ')') }
    }))
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
  console.log('Send "mindmem status" in the client to verify host activation.')
  try {
    const path = process.env.MINDMEM_AGENT_PROFILE || process.env.MINDMEM_CONFIG
    if (!path) {
      const stat = lstatSync(defaultConfigPath(), { throwIfNoEntry: false })
      if (stat?.isFile() && stat.nlink > 1) {
        fail('Config has multiple hard links. If init was interrupted, verify and remove only the extra link in ~/.mindmem/.init-*/ before retrying.')
        return 1
      }
    }
    const config = loadClientConfig(path, cwd)
    const model = config?.model
    const embedding = config?.embedding
    if (config) console.log('OK Private config for the current project')
    else if (lstatSync(defaultConfigPath(), { throwIfNoEntry: false })) console.log('SKIP Config excludes this project.')
    else console.log('Local defaults. Run mindmem init to configure a model.')

    if (offline || !model) console.log('SKIP Endpoint (' + (offline ? 'offline' : 'local only') + ')')
    else if (model.apiKeyEnv && !process.env[model.apiKeyEnv]?.trim()) fail('Endpoint credential missing. Set the configured environment variable.')
    else {
      const { ask } = await import('./llm.ts')
      const reply = await ask(model, 'Reply with the JSON object {"ok":true} only.', { probe: 'mindmem' },
        AbortSignal.timeout(6000)).catch((error: unknown) => {
          warn('model', error)
          return undefined
        })
      if (reply?.ok === true) console.log('OK Endpoint returned the test JSON')
      else fail('Endpoint probe failed. Check URL, model, authentication and JSON response support.')
    }

    if (embedding) {
      if (offline) console.log('SKIP Embedding endpoint (offline)')
      else if (embedding.apiKeyEnv && !process.env[embedding.apiKeyEnv]?.trim()) fail('Embedding credential missing. Set the configured environment variable.')
      else {
        const vecs = await encodeTexts(embedding, ['mindmem'], AbortSignal.timeout(6000)).catch((error: unknown) => {
          warn('embeddings', error)
          return undefined
        })
        if (vecs?.[0]) console.log('OK Embedding endpoint returned a normalized vector')
        else fail('Embedding endpoint probe failed. Check URL, model and authentication.')
      }
    }
  } catch (error) { fail('Config unavailable. Check project scope, owner, permissions (0600) and JSON fields. (' + failureCode(error) + ')') }
  return Number(failed)
}

function printReport(report: () => string): number {
  try {
    console.log(report())
    return 0
  } catch (error) {
    console.error('FAIL Unable to read local memory storage. (' + failureCode(error) + ')')
    return 1
  }
}

function parseClientOption(rest: string[]): { client?: ReturnType<typeof parseStoreTarget>; rest: string[] } | undefined {
  const remaining: string[] = []
  let client: ReturnType<typeof parseStoreTarget>
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--client') {
      const target = parseStoreTarget(rest[++i])
      if (!target) return undefined
      client = target
    } else {
      remaining.push(rest[i]!)
    }
  }
  return { client, rest: remaining }
}

export async function main(args: string[]) {
  const [command, ...rest] = args
  if (command === '--help' || command === '-h') { console.log(usage); return 0 }
  if (command === 'mcp') {
    const { runMcpServer } = await import('./mcp.ts')
    return await runMcpServer(rest)
  }

  let sqliteVersion: unknown
  try {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(':memory:')
    try {
      db.exec('CREATE TABLE probe (value INTEGER) STRICT')
      sqliteVersion = db.prepare('SELECT sqlite_version() AS version').get()?.version
    } finally { db.close() }
  } catch {
    console.error('FAIL SQLite. Use a supported Node.js build with node:sqlite enabled.')
    return 1
  }

  const cwd = realpathSync.native(process.cwd())
  if (command === 'audit' || command === 'export') {
    const parsedClient = parseClientOption(rest)
    if (!parsedClient) { console.error(usage); return 2 }
    let cfg
    try { cfg = loadClientConfig(process.env.MINDMEM_AGENT_PROFILE || process.env.MINDMEM_CONFIG, cwd) }
    catch (error) {
      console.error('FAIL Config unavailable. Check project scope, owner, permissions (0600) and JSON fields. (' + failureCode(error) + ')')
      return 1
    }
    if (command === 'audit') {
      const flags = parseFlags(parsedClient.rest, ['--json'])
      if (!flags) { console.error(usage); return 2 }
      return printReport(() => formatAudit(cwd, cfg, { json: flags.has('--json'), client: parsedClient.client }))
    }
    let fmt: 'md' | 'json' = 'md'
    let pinnedOnly = false
    for (let i = 0; i < parsedClient.rest.length; i++) {
      const arg = parsedClient.rest[i]
      if (arg === '--pinned') pinnedOnly = true
      else if (arg === '--format') {
        const next = parsedClient.rest[++i]
        if (next !== 'md' && next !== 'json') { console.error(usage); return 2 }
        fmt = next
      } else {
        console.error(usage)
        return 2
      }
    }
    return printReport(() => formatExport(cwd, cfg, { format: fmt, pinnedOnly, client: parsedClient.client }))
  }

  if (command === 'doctor') {
    const flags = parseFlags(rest, ['--offline'])
    if (!flags) { console.error(usage); return 2 }
    console.log('OK Node.js ' + process.version)
    console.log('OK SQLite ' + sqliteVersion)
    return doctor(cwd, flags.has('--offline'))
  }
  if (command === 'init') {
    const flags = parseFlags(rest, ['--local', '--all', '--shared', '--archive'])
    if (!flags) { console.error(usage); return 2 }
    console.log('OK Node.js ' + process.version)
    console.log('OK SQLite ' + sqliteVersion)
    try { return await init(cwd, flags) }
    catch (error) {
      console.error('FAIL Setup cancelled or invalid. Check endpoint, model, variable name and file permissions. (' + failureCode(error) + ')')
      return 1
    }
  }
  if (command === 'add') {
    const flags = parseFlags(rest, ['--all', '--shared', '--archive'])
    if (!flags) { console.error(usage); return 2 }
    console.log('OK Node.js ' + process.version)
    console.log('OK SQLite ' + sqliteVersion)
    try { return addProject(cwd, flags) }
    catch (error) {
      console.error('FAIL Unable to update ~/.mindmem/config.json. Check file permissions and scope. (' + failureCode(error) + ')')
      return 1
    }
  }

  console.error(usage)
  return 2
}
