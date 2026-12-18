/** Only fixed operation names and recognized categories may leave the failing component. */
type Operation =
  | 'config' | 'learning' | 'pending turn' | 'turn cleanup' | 'hook' | 'hook input' | 'MCP' | 'package metadata'
  | 'embeddings' | 'vector cache' | 'model' | 'response cleanup' | 'rollback' | 'workspace file' | 'file references'
  | 'project state' | 'repair record' | 'repair source' | 'checker' | 'repair advice' | 'repair diagnosis'

const knownCodes = new Set([
  'ENOENT', 'ENOTDIR', 'EISDIR', 'ELOOP', 'EACCES', 'EPERM', 'EBUSY', 'EMFILE', 'ENFILE',
  'EROFS', 'ENOSPC', 'EIO', 'ETIMEDOUT', 'ERR_SQLITE_ERROR', 'ABORT_ERR',
  'INVALID_DATA', 'UNSAFE_FILE', 'FILE_CHANGED',
])

/** Never interpolate an exception message, URL, response, arbitrary error code or stack. */
export function failureCode(error: unknown): string {
  if (error instanceof SyntaxError) return 'INVALID_DATA'
  if (error instanceof DOMException && error.name === 'TimeoutError') return 'TIMEOUT'
  const code: unknown = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code')?.value : undefined
  if (code === 'ERR_ENCODING_INVALID_ENCODED_DATA' || code === 'ERR_INVALID_URL') return 'INVALID_DATA'
  return typeof code === 'string' && knownCodes.has(code) ? code : 'UNAVAILABLE'
}

export function warn(operation: Operation, error?: unknown): void {
  console.warn('mindmem: ' + operation + ' (' + failureCode(error) + ')')
}

export async function cancelResponse(body: { cancel(): Promise<void> } | null): Promise<void> {
  try { await body?.cancel() }
  catch (error) { warn('response cleanup', error) }
}

/** Most probed manifests are absent in any given project. */
export function warnWorkspaceProbe(error: unknown): void {
  if (failureCode(error) !== 'ENOENT') warn('workspace file', error)
}

/** Errors sent to a host must not retain native path, input, or cause fields. */
export function readFailure(label: 'Repair source' | 'Config', error: unknown): Error {
  const code = failureCode(error)
  return Object.assign(new Error(label + ' unavailable (' + code + ')'), { code })
}
