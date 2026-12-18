/** Shared security, retention, overwrite, and workspace-grounding policy (zero npm dependencies). */
import { createHash } from 'node:crypto'
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync, type Stats } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { readFailure, warn, warnWorkspaceProbe } from './diagnostics.ts'

export const RETENTION_MS = 90 * 86400000
export const MAX_ARCHIVE_ENTRIES = 512
export const MAX_FILE_REFS = 6
export const MAX_FILE_BYTES = 256 * 1024
export const SEMANTIC_MATCH_THRESHOLD = 0.45

export interface WorkspaceFileRef {
  path: string
  digest: string
}

/** Return true only when `file` lies strictly outside `root` (or crosses roots on Windows). */
export function outside(root: string, file: string): boolean {
  const rel = relative(root, file)
  return rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)
}

/** Enforce owner-only file permissions on POSIX while keeping Windows file validation clean. */
export function isOwnerOnlyFile(stat: Stats): boolean {
  if (!stat.isFile() || stat.nlink !== 1) return false
  if (process.platform === 'win32') return true
  return (stat.mode & 0o077) === 0 && stat.uid === process.getuid?.()
}

/** Enforce non-world/group-writable directory ownership on POSIX. */
export function isOwnerOnlyDir(stat: Stats): boolean {
  if (!stat.isDirectory() || stat.isSymbolicLink()) return false
  if (process.platform === 'win32') return true
  return stat.uid === process.getuid?.() && (stat.mode & 0o022) === 0
}

class UnsafeConfig extends Error {
  readonly code = 'UNSAFE_FILE'
  constructor() { super('Unsafe config file') }
}

/** Read a small UTF-8 file strictly owned by the current user and never via symlink. */
export function readOwnerFile(path: string, limit: number): string {
  let fd: number | undefined
  try {
    if (lstatSync(path).isSymbolicLink()) throw new UnsafeConfig()
    const flags = constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0)
    fd = openSync(path, flags)
    const stat = fstatSync(fd)
    if (!isOwnerOnlyFile(stat) || stat.size > limit) throw new UnsafeConfig()
    const bytes = readFileSync(fd)
    if (bytes.length !== stat.size) throw readFailure('Config', { code: 'FILE_CHANGED' })
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch (error) {
    if (error instanceof UnsafeConfig) throw error
    throw readFailure('Config', error)
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

/** Auto-learned writes never clobber pinned records, manual entries, or cross-track lessons. */
export function canAutoOverwrite(
  target: { pinned?: boolean; manual?: boolean; sourceKind?: string } | undefined,
  nextSourceKind?: string,
): boolean {
  if (!target) return true
  if (target.pinned || target.manual !== false) return false
  return (nextSourceKind === 'execution') === (target.sourceKind === 'execution')
}

function resolveInsideWorkspace(realCwd: string, candidate: string) {
  const trimmed = candidate.trim()
  if (!trimmed || isAbsolute(trimmed) || trimmed.split(/[\\/]/u).includes('..')) return
  const referenced = resolve(realCwd, trimmed)
  const rel = relative(realCwd, referenced)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return
  const realTarget = realpathSync(referenced)
  const target = relative(realCwd, realTarget)
  if (!target || target.startsWith('..') || isAbsolute(target)) return
  const stat = lstatSync(realTarget)
  if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return
  return { posixPath: rel.split(sep).join('/'), realTarget }
}

/** Hash validated regular workspace files strictly inside canonical `cwd`. */
export function resolveWorkspaceFileRefs(cwd: string, paths: readonly string[]): WorkspaceFileRef[] {
  let realCwd: string
  try { realCwd = realpathSync(cwd) } catch (error) { warn('workspace file', error); return [] }
  const refs: WorkspaceFileRef[] = []
  const seen = new Set<string>()
  for (const candidate of paths) {
    if (refs.length >= MAX_FILE_REFS) break
    try {
      const target = resolveInsideWorkspace(realCwd, candidate)
      if (!target || seen.has(target.posixPath)) continue
      const digest = createHash('sha256').update(readFileSync(target.realTarget)).digest('hex')
      seen.add(target.posixPath)
      refs.push({ path: target.posixPath, digest })
    } catch (error) {
      warnWorkspaceProbe(error)
    }
  }
  return refs
}

/** Flag referenced workspace files that are missing, modified, oversized, unreadable, or outside `cwd`. */
export function detectWorkspaceStaleFiles(cwd: string, refs: readonly WorkspaceFileRef[]): string[] {
  if (!refs.length) return []
  let realCwd: string
  try { realCwd = realpathSync(cwd) } catch (error) {
    warn('workspace file', error)
    return refs.map(ref => ref.path)
  }
  const stale: string[] = []
  for (const ref of refs) {
    try {
      const target = resolveInsideWorkspace(realCwd, ref.path)
      if (!target || createHash('sha256').update(readFileSync(target.realTarget)).digest('hex') !== ref.digest) {
        stale.push(ref.path)
      }
    } catch (error) {
      warnWorkspaceProbe(error)
      stale.push(ref.path)
    }
  }
  return stale
}
