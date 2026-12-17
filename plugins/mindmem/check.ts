/** A trusted private profile binds one local regression to one source file. */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, constants, fstatSync, openSync, readFileSync, realpathSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sensitive } from './sensitive.ts'

export interface Profile {
  root: string
  python: string
  file: string
  line: number
  test: string
  model?: string
  port?: number
  learnFrom?: { root: string; profile: string }[]
}

export interface Edit { first: number; last: number; replacement: string }
export interface Check {
  initial: unknown
  excerpts?: unknown[]
  verified?: true
  candidate?: string
  fault?: unknown
  reason?: 'regression' | 'syntax' | 'policy' | 'format' | 'size' | 'range' | 'window' | 'unchanged'
}

const script = fileURLToPath(new URL('./runner/check.py', import.meta.url))
export const digest = (s: string) => createHash('sha256').update(s).digest('hex')

function outside(root: string, file: string) {
  const path = relative(root, file)
  return path === '..' || path.startsWith('..' + sep)
}

function read(path: string, limit: number, ownerOnly = false) {
  if (realpathSync(path) !== path) throw Error('Unexpected link')
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.size > limit || stat.nlink !== 1 ||
      (ownerOnly && (stat.mode & 0o077 || stat.uid !== process.getuid?.()))) throw Error('Unsafe input')
    const bytes = readFileSync(fd)
    if (bytes.length !== stat.size) throw Error('Unstable input')
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } finally { closeSync(fd) }
}

/** The host supplies this path outside the repository. Never accept settings from a tool call. */
export function loadProfile(path: string, cwd: string): Profile {
  const root = realpathSync(cwd)
  if (!isAbsolute(path) || !outside(root, realpathSync(path))) throw Error('Expected private profile')
  const { root: project, file, python, line, test, port, model, learnFrom } = JSON.parse(read(path, 32768, true))
  if (project !== root || typeof file !== 'string' || !/^(?:[\w-]+\/)*[\w-]+\.py$/u.test(file) ||
      typeof python !== 'string' || !isAbsolute(python) || !outside(root, resolve(python)) || !outside(root, realpathSync(python)) ||
      !Number.isSafeInteger(line) || line < 1 || typeof test !== 'string' || !test.trim() || test.length > 12000 ||
      (port !== undefined && (!Number.isSafeInteger(port) || port < 1 || port > 65535)) ||
      (model !== undefined && (typeof model !== 'string' || !model.trim() || model.length > 160)) ||
      (model === undefined) !== (port === undefined)) throw Error('Invalid checker settings')
  if (learnFrom !== undefined) {
    if (!Array.isArray(learnFrom) || learnFrom.length > 4 || learnFrom.some(link =>
      !link || typeof link.root !== 'string' || typeof link.profile !== 'string' ||
      !isAbsolute(link.root) || !isAbsolute(link.profile) || resolve(link.root) !== link.root ||
      resolve(link.profile) !== link.profile || !outside(root, link.root) || !outside(link.root, root) ||
      !outside(root, link.profile) || !outside(link.root, link.profile) || !outside(link.root, path)) ||
      new Set(learnFrom.map(link => link.root)).size !== learnFrom.length) throw Error('Invalid experience source')
  }
  return { root, file, python, line, test, port, model, learnFrom }
}

/** Never supply arbitrary repository files or the host environment to the child. */
export function source(profile: Profile) {
  const { root, file } = profile
  const text = read(join(root, file), 262144)
  if (sensitive(text) || text.includes('\0') || /[\r\v\f\x1c-\x1e\x85\u2028\u2029]/u.test(text)) throw Error('Unsupported source')
  return text
}

export function windowOf(content: string, line: number) {
  const first = Math.max(1, line - 24)
  const lines = content.split('\n')
  if (lines.at(-1) === '') lines.pop()
  return lines.slice(first - 1, line + 24).map((text, i) => [first + i, text] as const)
}

/** Run the unedited and candidate sources in isolation. A missing result is never a failure receipt. */
export async function runCheck(profile: Profile, patch?: Edit, signal?: AbortSignal, baseline?: string): Promise<Check> {
  const { file, line, python, test } = profile
  const before = source(profile)
  const content = baseline ?? before
  const result = await new Promise<Check>((ok, fail) => {
    const proc = execFile(python, ['-I', '-B', script], {
      signal, cwd: '/', env: { PATH: '/usr/bin:/bin' }, timeout: 28000, maxBuffer: 65536,
    }, (error, output) => {
      if (error) return fail(Error('Regression unavailable'))
      try { ok(JSON.parse(output)) } catch { fail(Error('Incomplete checker result')) }
    })
    proc.stdin!.on('error', fail)
    proc.stdin!.end(JSON.stringify({ file, line, content, test, patch }))
  })
  if (source(profile) !== before || !result.initial || (patch && !result.verified && !result.reason)) throw Error('Unstable regression')
  if ((result.verified || result.reason === 'regression') && (!result.candidate || !/^[0-9a-f]{64}$/u.test(result.candidate))) {
    throw Error('Missing checked candidate')
  }
  return result
}
