/** Run the optional SDK against an isolated SQLite store and local embeddings. */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { FAIR_MEM0_INSTRUCTIONS } from '../requests.ts'

export { FAIR_MEM0_INSTRUCTIONS }

const original = process.cwd()
const home = mkdtempSync(join(tmpdir(), 'mindmem-sdk-'))
process.env.MEM0_TELEMETRY = 'false'
process.env.HOME = process.env.USERPROFILE = home
process.chdir(home)
process.once('exit', () => {
  process.chdir(original)
  rmSync(home, { recursive: true, force: true })
})
delete process.env.OPENAI_API_KEY
delete process.env.MAGPIE_GATEWAY_KEY
// The SDK loads the optional local BM25 and entity libraries using CommonJS.
const { Memory } = createRequire(import.meta.url)('mem0ai/oss') as typeof import('mem0ai/oss')

export function openStore(port: number, customInstructions?: string) {
  assert(Number.isInteger(port) && port > 0 && port <= 65535)
  const onDevice = process.env.MINDMEM_LOCAL_REPAIR_STUDY === 'yes'
  if (onDevice) assert(port === 48626 && process.env.MINDMEM_LLAMA_KEY)
  return new Memory({
    disableHistory: true,
    ...(customInstructions ? { customInstructions } : {}),
    vectorStore: { provider: 'memory', config: { collectionName: 'mem', dimension: 1024, dbPath: ':memory:' } },
    embedder: { provider: 'openai', config: { baseURL: 'http://127.0.0.1:' + port + '/v1', model: 'Qwen3-Embedding-0.6B', apiKey: onDevice ? process.env.MINDMEM_LLAMA_KEY! : randomUUID() } },
    llm: { provider: 'openai', config: { baseURL: 'http://127.0.0.1:1/v1', model: 'disabled', apiKey: randomUUID() } },
  })
}
