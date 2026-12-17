/** Terminal setup for standalone client hooks. No host process or user notes are needed. */
import { execFile } from 'node:child_process'
import { linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { defaultConfigPath, loadClientConfig, validKeyEnv } from './config.ts'
import { sensitive } from './sensitive.ts'

const root = dirname(fileURLToPath(import.meta.url))
const usage = 'mindmem init [--local]   Create a private config for this directory.\n'
  + 'mindmem doctor [--offline]   Test SQLite, bundled hooks and the configured model with one synthetic request.'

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

async function init(cwd: string, local: boolean) {
  const path = defaultConfigPath()
  const folder = dirname(path)
  if (process.env.MINDMEM_AGENT_PROFILE || process.env.MINDMEM_CONFIG) {
    console.error('FAIL Unset MINDMEM_AGENT_PROFILE and MINDMEM_CONFIG to initialize the default file.')
    return 1
  }
  if (!relative(cwd, path).startsWith('..' + sep)) {
    console.error('FAIL Run init from a project outside the config directory, not your home directory.')
    return 1
  }
  if (lstatSync(path, { throwIfNoEntry: false })) {
    console.error('FAIL ~/.mindmem/config.json already exists. Nothing was replaced. Run mindmem doctor.')
    return 1
  }
  const settings = local ? {} : await answers()
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const stat = lstatSync(folder)
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o022)) {
    console.error('FAIL Expected an owned, non-symlink ~/.mindmem directory without group or public write access.')
    return 1
  }
  // Publish only validated bytes. A racing writer or a dangling symlink must never be replaced.
  const scratch = mkdtempSync(join(folder, '.init-'))
  try {
    const temp = join(scratch, 'config.json')
    writeFileSync(temp, JSON.stringify({ root: cwd, ...settings }, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
    loadClientConfig(temp, cwd)
    linkSync(temp, path)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
  console.log('OK ~/.mindmem/config.json (0600) for the current project. Run mindmem doctor.')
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
    if (action.command !== 'node "${' + variable + '}/hook.ts" ' + host) throw Error('Hook command')
  }
  const event = (hook_event_name: string, prompt?: string) => new Promise<string>((resolve, reject) => {
    const child = execFile(process.execPath, [join(root, 'hook.ts'), host], {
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
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'mindmem-doctor-')))
  try {
    await Promise.all((Object.keys(hosts) as Host[]).map(async host => {
      try {
        await probeHook(host, home)
        console.log('OK ' + host + ' bundled hooks')
      } catch { fail(host + ' hooks. Check the plugin files and Node.js installation.') }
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
    if (config) console.log('OK Private config for the current project')
    else if (lstatSync(defaultConfigPath(), { throwIfNoEntry: false })) console.log('SKIP Config excludes this project.')
    else console.log('Local defaults. Run mindmem init to configure a model.')
    if (offline || !model) console.log('SKIP Endpoint (' + (offline ? 'offline' : 'local only') + ')')
    else if (model.apiKeyEnv && !process.env[model.apiKeyEnv]?.trim()) fail('Endpoint credential missing. Set the configured environment variable.')
    else {
      const { ask } = await import('./learning.ts')
      const reply = await ask(model, 'Reply with the JSON object {"ok":true} only.', { probe: 'mindmem' },
        AbortSignal.timeout(6000)).catch(() => undefined)
      if (reply?.ok === true) console.log('OK Endpoint returned the test JSON')
      else fail('Endpoint probe failed. Check URL, model, authentication and JSON response support.')
    }
  } catch { fail('Config unavailable. Check project scope, owner, permissions (0600) and JSON fields.') }
  return Number(failed)
}

export async function main(args: string[]) {
  const [command, flag] = args
  if (command === '--help' || command === '-h') { console.log(usage); return 0 }
  if (args.length > 2 || !['init', 'doctor'].includes(command ?? '')
    || (flag !== undefined && flag !== (command === 'init' ? '--local' : '--offline'))) {
    console.error(usage)
    return 2
  }
  console.log('OK Node.js ' + process.version)
  try {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(':memory:')
    try {
      db.exec('CREATE TABLE probe (value INTEGER) STRICT')
      console.log('OK SQLite ' + db.prepare('SELECT sqlite_version() AS version').get()?.version)
    } finally { db.close() }
  } catch {
    console.error('FAIL SQLite. Use a supported Node.js build with node:sqlite enabled.')
    return 1
  }
  const cwd = realpathSync(process.cwd())
  if (command === 'doctor') return doctor(cwd, flag === '--offline')
  try { return await init(cwd, flag === '--local') }
  catch {
    console.error('FAIL Setup cancelled or invalid. Check endpoint, model, variable name and file permissions.')
    return 1
  }
}
