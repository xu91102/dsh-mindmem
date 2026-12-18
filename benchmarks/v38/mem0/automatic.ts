/** Standalone SDK process. Substitute only the disabled generation endpoint, leaving inference and storage to Mem0. */
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { z } from 'zod'
import { start } from '../automatic.ts'
import { model, type Cost } from '../live-gateway.ts'

const port = Number(process.argv[2])
const fair = process.env.MEM0_FAIR_INSTRUCTIONS === 'yes'
const { gateway, record, turns } = start(fair ? 'mem0-fair' : 'mem0')
// OpenAI v4 captures fetch when the web shim is loaded. Restrict the override to that import.
const transport = globalThis.fetch
let generate: typeof fetch | undefined
try {
  globalThis.fetch = (url, options) => {
    if (String(url) === 'http://127.0.0.1:1/v1/chat/completions') {
      assert(generate)
      return generate(url, options)
    }
    assert.equal(String(url), 'http://127.0.0.1:' + port + '/v1/embeddings')
    return transport(url, options)
  }
  createRequire(import.meta.url)('openai/shims/web')
} finally { globalThis.fetch = transport }
const { openStore, FAIR_MEM0_INSTRUCTIONS } = await import('./client.ts')
const customInstructions = fair ? FAIR_MEM0_INSTRUCTIONS : undefined
try {
  for (const row of turns) {
    const [, id, text] = row
    const costs: Cost[] = []
    let attempted = false
    generate = async (_url, options) => {
      assert(!attempted && options?.method === 'POST' && typeof options.body === 'string')
      attempted = true
      const { messages } = z.object({
        model: z.literal('disabled'),
        messages: z.tuple([z.object({ role: z.literal('system'), content: z.string() }),
          z.object({ role: z.literal('user'), content: z.string() })]),
      }).parse(JSON.parse(options.body))
      assert(messages[1].content.includes(text))
      assert.equal(messages[1].content.includes(FAIR_MEM0_INSTRUCTIONS), fair)
      const reply = await gateway.send(id, 'select', messages, 1024)
      costs.push(reply.cost)
      return Response.json({ model, choices: [{ message: { role: 'assistant', content: reply.content }, finish_reason: 'stop' }] })
    }
    const db = openStore(port, customInstructions)
    await db.add(text, { userId: id, infer: true })
    const saved = await db.getAll({ filters: { user_id: id }, topK: 20 })
    assert.equal(costs.length, 1)
    record(row, saved.results.map(r => r.memory), costs)
  }
} finally { gateway.close() }
