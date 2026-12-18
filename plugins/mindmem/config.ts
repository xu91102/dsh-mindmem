/** Opt-in client memory configuration, decoupled from Python regression settings. */
import { createHash } from 'node:crypto'
import { lstatSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { readFailure } from './core/diagnostics.ts'
import { outside, readOwnerFile } from './core/policy.ts'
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

export interface EmbeddingEndpoint {
  url: string
  model: string
  apiKeyEnv?: string
}

export interface ClientMemoryConfig {
  root: string
  digest: string
  model?: ModelEndpoint
  embedding?: EmbeddingEndpoint
  repair?: Profile
  sharedStore?: boolean
  archive?: boolean
  projectState?: boolean
}

function normalizeEndpoint(raw: string, leaf: '/chat/completions' | '/embeddings' = '/chat/completions'): string {
  if (raw.length > 512) throw Error('Endpoint URL too long')
  let url: URL
  try { url = new URL(raw) } catch { throw Error('Invalid endpoint URL') }
  if (url.username || url.password || url.hash) throw Error('Invalid endpoint URL')
  const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]'
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw Error('Endpoint must use https or loopback http')
  }
  const cleanPath = url.pathname.replace(/\/+$/u, '')
  url.pathname = cleanPath.endsWith(leaf)
    ? cleanPath
    : cleanPath.endsWith('/v1') ? `${cleanPath}${leaf}` : `${cleanPath}/v1${leaf}`
  return url.toString()
}

/** Only accept the name of an environment variable, never its value. */
export function validKeyEnv(name: unknown): name is string {
  return typeof name === 'string' && /^[A-Z_][A-Z0-9_]{0,63}$/u.test(name) && !sensitive(name)
}

function canonical(path: string) {
  try { return realpathSync.native(path) }
  catch (error) { throw readFailure('Config', error) }
}

export function defaultConfigPath(): string {
  return join(homedir(), '.mindmem', 'config.json')
}

/**
 * Load an opt-in client configuration outside the repository.
 * Returns undefined only when no explicit path is given and `~/.mindmem/config.json` does not exist.
 */
export function loadClientConfig(explicitPath: string | undefined, cwd: string): ClientMemoryConfig | undefined {
  const root = canonical(cwd)
  let target = explicitPath
  let fromDefault = false
  if (!target) {
    const candidate = defaultConfigPath()
    try {
      if (!lstatSync(candidate, { throwIfNoEntry: false })) return undefined
    } catch (error) { throw readFailure('Config', error) }
    target = candidate
    fromDefault = true
  }
  if (!isAbsolute(target) || !outside(root, canonical(target))) throw Error('Expected private config outside repository')
  const rawText = readOwnerFile(target, 32768)
  let parsed: unknown
  try { parsed = JSON.parse(rawText) }
  catch (error) { throw readFailure('Config', error) }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error('Invalid config object')
  const raw = parsed as Record<string, unknown>
  for (const forbidden of ['apiKey', 'api_key', 'token', 'secret', 'password']) {
    if (Object.hasOwn(raw, forbidden)) throw Error('Use apiKeyEnv instead of literal credentials')
    if (raw.embedding && typeof raw.embedding === 'object' && !Array.isArray(raw.embedding)
      && Object.hasOwn(raw.embedding as Record<string, unknown>, forbidden)) {
      throw Error('Use apiKeyEnv instead of literal credentials')
    }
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

  let embedding: EmbeddingEndpoint | undefined
  if (raw.embedding !== undefined) {
    if (!raw.embedding || typeof raw.embedding !== 'object' || Array.isArray(raw.embedding)) {
      throw Error('Invalid embedding config')
    }
    const emb = raw.embedding as Record<string, unknown>
    if (typeof emb.endpoint !== 'string') throw Error('Invalid embedding endpoint')
    if (typeof emb.model !== 'string' || !emb.model.trim() || emb.model.length > 160) throw Error('Invalid embedding model')
    if (emb.apiKeyEnv !== undefined && !validKeyEnv(emb.apiKeyEnv)) throw Error('Invalid embedding apiKeyEnv')
    embedding = {
      url: normalizeEndpoint(emb.endpoint, '/embeddings'),
      model: emb.model.trim(),
      ...(emb.apiKeyEnv ? { apiKeyEnv: emb.apiKeyEnv } : {}),
    }
  }

  if (raw.projectState !== undefined && typeof raw.projectState !== 'boolean') throw Error('Invalid projectState')
  if (raw.projectState && (!model || hasRepair)) throw Error('Project state requires a non-repair model configuration')
  const repair = hasRepair ? repairProfile(target, root, raw, model) : undefined
  return {
    root,
    digest: createHash('sha256').update(rawText).digest('hex'),
    ...(model ? { model } : {}),
    ...(raw.projectState ? { projectState: true } : {}),
    ...(embedding ? { embedding } : {}),
    ...(repair ? { repair } : {}),
    ...(sharedStore !== undefined ? { sharedStore } : {}),
    ...(archive !== undefined ? { archive } : {}),
  }
}

/** Use the same validated settings for the checker and client, including cross-project sources. */
function repairProfile(path: string, root: string, raw: Record<string, unknown>, service?: ModelEndpoint): Profile {
  const { file, python, line, test, learnFrom } = raw
  if (raw.root !== root || canonical(path) !== path || typeof file !== 'string' || !/^(?:[\w-]+\/)*[\w-]+\.py$/u.test(file) ||
      typeof python !== 'string' || !isAbsolute(python) || !outside(root, resolve(python)) || !outside(root, canonical(python)) ||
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
