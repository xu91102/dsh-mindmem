/** Opt-in client memory configuration, decoupled from Python regression settings. */
import { createHash } from 'node:crypto'
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { sensitive } from './sensitive.ts'

export interface Profile {
  root: string
  python: string
  file: string
  line: number
  test: string
  model?: string
  port?: number
  endpoint?: string
  learnFrom?: { root: string; profile: string }[]
}

export interface ModelEndpoint {
  url: string
  model: string
  apiKeyEnv?: string
  disableThinking: boolean
}

export interface ClientMemoryConfig {
  root: string
  digest: string
  model?: ModelEndpoint
  repair?: Profile
  sharedStore?: boolean
  archive?: boolean
}

function outside(root: string, file: string) {
  const path = relative(root, file)
  return path === '..' || path.startsWith('..' + sep)
}

function readOwnerFile(path: string, limit: number): string {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.size > limit || stat.nlink !== 1
      || (stat.mode & 0o077) || stat.uid !== process.getuid?.()) throw Error('Unsafe config file')
    const bytes = readFileSync(fd)
    if (bytes.length !== stat.size) throw Error('Unstable config file')
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } finally { closeSync(fd) }
}

function normalizeEndpoint(raw: string): string {
  if (raw.length > 512) throw Error('Endpoint URL too long')
  const url = new URL(raw)
  if (url.username || url.password || url.hash) throw Error('Invalid endpoint URL')
  const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]'
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw Error('Endpoint must use https or loopback http')
  }
  const cleanPath = url.pathname.replace(/\/+$/u, '')
  url.pathname = cleanPath.endsWith('/chat/completions')
    ? cleanPath
    : cleanPath.endsWith('/v1') ? `${cleanPath}/chat/completions` : `${cleanPath}/v1/chat/completions`
  return url.toString()
}

/** Only accept the name of an environment variable, never its value. */
export function validKeyEnv(name: unknown): name is string {
  return typeof name === 'string' && /^[A-Z_][A-Z0-9_]{0,63}$/u.test(name) && !sensitive(name)
}

export function defaultConfigPath(): string {
  return join(homedir(), '.mindmem', 'config.json')
}

/**
 * Load an opt-in client configuration outside the repository.
 * Returns undefined only when no explicit path is given and `~/.mindmem/config.json` does not exist.
 */
export function loadClientConfig(explicitPath: string | undefined, cwd: string): ClientMemoryConfig | undefined {
  const root = realpathSync(cwd)
  let target = explicitPath
  let fromDefault = false
  if (!target) {
    const candidate = defaultConfigPath()
    if (!lstatSync(candidate, { throwIfNoEntry: false })) return undefined
    target = candidate
    fromDefault = true
  }
  if (!isAbsolute(target) || !outside(root, realpathSync(target))) throw Error('Expected private config outside repository')
  const rawText = readOwnerFile(target, 32768)
  const parsed: unknown = JSON.parse(rawText)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error('Invalid config object')
  const raw = parsed as Record<string, unknown>
  for (const forbidden of ['apiKey', 'api_key', 'token', 'secret', 'password']) {
    if (Object.hasOwn(raw, forbidden)) throw Error('Use apiKeyEnv instead of literal credentials')
  }
  if (sensitive(JSON.stringify({ ...raw, test: undefined }))) {
    throw Error('Sensitive credentials are not allowed in config')
  }
  const hasRepair = ['file', 'python', 'line', 'test', 'learnFrom'].some(k => raw[k] !== undefined)
  if ([raw.root, raw.projects, raw.scope].filter(v => v !== undefined).length !== 1) {
    throw Error('Invalid memory config scope')
  }
  if (raw.root !== undefined) {
    if (typeof raw.root !== 'string' || !isAbsolute(raw.root)) throw Error('Invalid memory config scope')
    if (raw.root !== root) {
      if (fromDefault) return undefined
      throw Error('Config root mismatch')
    }
  } else if (raw.projects !== undefined) {
    if (!Array.isArray(raw.projects) || raw.projects.length > 32
      || raw.projects.some(p => typeof p !== 'string' || !isAbsolute(p) || resolve(p) !== p)) {
      throw Error('Invalid memory config scope')
    }
    if (!raw.projects.includes(root)) {
      if (fromDefault) return undefined
      throw Error('Project not authorized in config')
    }
  } else if (raw.scope === 'all' && !hasRepair) {
    // Explicit global scope for non-repair universal memory config.
  } else {
    throw Error('Invalid memory config scope')
  }

  const sharedStore = raw.sharedStore === undefined ? undefined
    : typeof raw.sharedStore === 'boolean' ? raw.sharedStore : (() => { throw Error('Invalid sharedStore') })()
  const archive = raw.archive === undefined ? undefined
    : typeof raw.archive === 'boolean' ? raw.archive : (() => { throw Error('Invalid archive') })()

  let model: ModelEndpoint | undefined
  const wantsModel = [raw.port, raw.endpoint, raw.model, raw.apiKeyEnv, raw.disableThinking].some(v => v !== undefined)
  if (wantsModel) {
    if (typeof raw.model !== 'string' || !raw.model.trim() || raw.model.length > 160) throw Error('Invalid model')
    if ((raw.port !== undefined) === (raw.endpoint !== undefined)) throw Error('Specify either port or endpoint')
    if (raw.disableThinking !== undefined && typeof raw.disableThinking !== 'boolean') throw Error('Invalid disableThinking')
    if (raw.apiKeyEnv !== undefined && !validKeyEnv(raw.apiKeyEnv)) {
      throw Error('Invalid apiKeyEnv')
    }
    let url: string
    let disableThinking: boolean
    if (raw.port !== undefined) {
      if (typeof raw.port !== 'number' || !Number.isSafeInteger(raw.port) || raw.port < 1 || raw.port > 65535) {
        throw Error('Invalid port')
      }
      url = `http://127.0.0.1:${raw.port}/v1/chat/completions`
      disableThinking = raw.disableThinking ?? true
    } else {
      if (typeof raw.endpoint !== 'string') throw Error('Invalid endpoint')
      url = normalizeEndpoint(raw.endpoint)
      disableThinking = raw.disableThinking ?? false
    }
    model = { url, model: raw.model.trim(), ...(raw.apiKeyEnv ? { apiKeyEnv: raw.apiKeyEnv } : {}), disableThinking }
  }

  const repair = hasRepair ? repairProfile(target, root, raw, model) : undefined
  return {
    root,
    digest: createHash('sha256').update(rawText).digest('hex'),
    ...(model ? { model } : {}),
    ...(repair ? { repair } : {}),
    ...(sharedStore !== undefined ? { sharedStore } : {}),
    ...(archive !== undefined ? { archive } : {}),
  }
}

/** Use the same validated settings for the checker and client, including cross-project sources. */
function repairProfile(path: string, root: string, raw: Record<string, unknown>, service?: ModelEndpoint): Profile {
  const { file, python, line, test, learnFrom } = raw
  if (raw.root !== root || realpathSync(path) !== path || typeof file !== 'string' || !/^(?:[\w-]+\/)*[\w-]+\.py$/u.test(file) ||
      typeof python !== 'string' || !isAbsolute(python) || !outside(root, resolve(python)) || !outside(root, realpathSync(python)) ||
      typeof line !== 'number' || !Number.isSafeInteger(line) || line < 1 || typeof test !== 'string' || !test.trim() || test.length > 12000) {
    throw Error('Invalid checker settings')
  }
  if (learnFrom !== undefined) {
    if (!Array.isArray(learnFrom) || learnFrom.length > 4 || learnFrom.some(link =>
      !link || typeof link.root !== 'string' || typeof link.profile !== 'string' ||
      !isAbsolute(link.root) || !isAbsolute(link.profile) || resolve(link.root) !== link.root ||
      resolve(link.profile) !== link.profile || !outside(root, link.root) || !outside(link.root, root) ||
      !outside(root, link.profile) || !outside(link.root, link.profile) || !outside(link.root, path)) ||
      new Set(learnFrom.map(link => link.root)).size !== learnFrom.length) throw Error('Invalid experience source')
  }
  // Preserve the original field order for existing port-based checker receipt hashes.
  const port = typeof raw.port === 'number' ? raw.port : undefined
  const model = typeof raw.model === 'string' ? raw.model : undefined
  const endpoint = raw.endpoint === undefined ? undefined : service?.url
  return { root, file, python, line, test, port, model, learnFrom, endpoint }
}

/** Require the private profile of a single trusted project, even without a client model. */
export function loadProfile(path: string, cwd: string): Profile {
  if (!isAbsolute(path)) throw Error('Expected private profile')
  const profile = loadClientConfig(path, cwd)?.repair
  if (!profile) throw Error('Invalid checker settings')
  return profile
}
