/** Load the optional SDK only in the isolated storage benchmark. */
import { createRequire } from 'node:module'

export function createStore(path: string) {
  const { MemoryVectorStore } = createRequire(import.meta.url)('mem0ai/oss') as typeof import('mem0ai/oss')
  return new MemoryVectorStore({ dimension: 64, dbPath: path, collectionName: 'test' })
}
