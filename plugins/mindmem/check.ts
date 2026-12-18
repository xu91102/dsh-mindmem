/** A trusted private profile binds one local regression to one source file. */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, constants, fstatSync, openSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { readFailure } from './core/diagnostics.ts'
import { root } from './layout.ts'
import type { Profile } from './config.ts'
import { sensitive } from './sensitive.ts'

export { loadProfile, type Profile } from './config.ts'

export interface Edit { first: number; last: number; replacement: string }
export interface Check {
  initial: unknown
  excerpts?: unknown[]
  verified?: true
  candidate?: string
  fault?: unknown
  reason?: 'regression' | 'syntax' | 'policy' | 'format' | 'size' | 'range' | 'window' | 'unchanged'
}

const script = join(root, 'runner', 'check.py')
export const digest = (s: string) => createHash('sha256').update(s).digest('hex')

function read(path: string, limit: number) {
  if (realpathSync.native(path) !== path) throw Error('Unexpected link')
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.size > limit || stat.nlink !== 1) throw Error('Unsafe input')
    const bytes = readFileSync(fd)
    if (bytes.length !== stat.size) throw readFailure('Repair source', { code: 'FILE_CHANGED' })
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } finally { closeSync(fd) }
}

export function source(profile: Profile) {
  const { root, file } = profile
  let text: string
  try {
    text = read(join(root, file), 262144)
  } catch (error) {
    throw readFailure('Repair source', error)
  }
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
    proc.stdin!.on('error', () => fail(Error('Regression input unavailable')))
    proc.stdin!.end(JSON.stringify({ file, line, content, test, patch }))
  })
  if (source(profile) !== before || !result.initial || (patch && !result.verified && !result.reason)) throw Error('Unstable regression')
  if ((result.verified || result.reason === 'regression') && (!result.candidate || !/^[0-9a-f]{64}$/u.test(result.candidate))) {
    throw Error('Missing checked candidate')
  }
  return result
}
