import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { z } from 'zod'
import type { Comparator, Send } from '../../fidelity/compare.ts'
import { model } from '../live-gateway.ts'

/** Keep SDK inference intact and route only its OpenAI calls through the same model and meter. */
export async function connect(port: number, send: Send) {
  const require = createRequire(import.meta.url)
  const transport = globalThis.fetch
  let attempted = 0
  let failed: unknown
  try {
    globalThis.fetch = async (url, options) => {
      try {
        if (String(url) === 'http://127.0.0.1:1/v1/chat/completions') {
          attempted++
          assert.equal(typeof options?.body, 'string')
          const { messages } = z.object({
            messages: z.array(z.object({ role: z.enum(['system', 'user']), content: z.string() })),
          }).parse(JSON.parse(String(options?.body)))
          const reply = await send(messages)
          return Response.json({ model, choices: [{ message: { role: 'assistant', content: reply.content }, finish_reason: 'stop' }] })
        }
        assert.equal(String(url), 'http://127.0.0.1:' + port + '/v1/embeddings')
        const response = await transport(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(60000) })
        assert(response.ok, 'Local embedder failed')
        return response
      } catch (error) {
        failed = error
        throw error
      }
    }
    require('openai/shims/web')
  } finally { globalThis.fetch = transport }
  const { openStore } = await import('./client.ts')
  return (id: string, custom?: string): Comparator => {
    const db = openStore(port, custom)
    const options = { filters: { user_id: id }, topK: 20 }
    return {
      async add(messages) {
        const before = attempted
        await db.add(messages, { userId: id, infer: true })
        if (failed) throw failed
        assert.equal(attempted, before + 1)
      },
      async search(query) {
        const rows = await db.search(query, options)
        if (failed) throw failed
        return rows.results.map(item => item.memory).join('\n')
      },
      async all() {
        return (await db.getAll(options)).results.map(item => item.memory).join('\n')
      },
    }
  }
}
