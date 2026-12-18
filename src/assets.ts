/** Check local model bytes before handing them to a native or WASM parser. */
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { failureCode } from '../plugins/mindmem/core/diagnostics.ts'
import { HarnessError } from '@deepseek-ai/dsh-llm'

/**
 * Return the same bytes whose checksum matched the pinned revision.
 * @param path - Absolute asset path.
 * @param sha256 - Expected lowercase digest.
 * @returns Verified asset bytes.
 */
export async function verifiedAsset(path: string, sha256: string): Promise<Buffer> {
  const bytes = await readFile(path).catch((error: unknown) => {
    throw new HarnessError('mindmem: model asset unavailable (' + failureCode(error) + ')', 'MINDMEM_ASSET_UNAVAILABLE')
  })
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) {
    throw new HarnessError('mindmem: bad checksum for model asset', 'MINDMEM_ASSET_MISMATCH')
  }
  return bytes
}
