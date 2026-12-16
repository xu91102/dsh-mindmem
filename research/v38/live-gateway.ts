/** Explicit live-test adapter. Only the isolated synthetic runner uses this transport. */
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'

export const model = 'workbuddy/deepseek-v4.1-flash'
export type Message = { role: 'system' | 'user'; content: string }
export type Cost = { stage: 'select'; input: number; output: number; cachedInput?: number; ms: number; model: string }
const result = z.object({
  model: z.literal(model),
  choices: z.tuple([z.object({ finish_reason: z.literal('stop'), message: z.object({ content: z.string().min(1) }) })]),
  usage: z.object({
    prompt_tokens: z.int().positive(),
    completion_tokens: z.int().positive(),
    prompt_tokens_details: z.object({ cached_tokens: z.int().nonnegative().nullish() }).nullish(),
  }),
})

const repairOutput = result.extend({
  choices: z.tuple([z.object({ finish_reason: z.enum(['stop', 'length']), message: z.object({ content: z.string() }) })]),
})

/** Reserve each attempt before sending, including a timeout or malformed response. Never retry silently. */
export function openGateway(path: string, limit: 115 | 300 = 300) {
  const apiKey = process.env.MAGPIE_GATEWAY_KEY
  const local = process.env.MINDMEM_LOCAL_GATEWAY === 'yes' && process.env.MINDMEM_REPAIR_COHORT === 'path'
    && process.env.MINDMEM_REPAIR_LIVE === 'yes'
  assert((apiKey || local) && process.env.MINDMEM_SYNTHETIC_LIVE === 'yes')
  const db = new DatabaseSync(path)
  db.exec('CREATE TABLE IF NOT EXISTS attempts(id INTEGER PRIMARY KEY CHECK(id <= 300), experiment TEXT, stage TEXT, cost TEXT)')
  const reserve = db.prepare('INSERT INTO attempts(experiment,stage) SELECT ?,? WHERE (SELECT COUNT(*) FROM attempts) < ?')
  const record = db.prepare('UPDATE attempts SET cost=? WHERE id=?')
  return {
    close() { db.close() },
    async send(experiment: string, stage: Cost['stage'], messages: Message[], maxTokens: number, signal?: AbortSignal, chargeTruncation = false) {
      const { changes, lastInsertRowid } = reserve.run(experiment, stage, limit)
      assert.equal(changes, 1, 'Request limit exhausted')
      const started = performance.now()
      const timeout = AbortSignal.timeout(60000)
      const response = await fetch('http://127.0.0.1:3425/v1/chat/completions', {
        method: 'POST', redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: 'Bearer ' + apiKey } : {}) },
        body: JSON.stringify({
          model, messages, stream: false, temperature: 0, max_tokens: maxTokens, thinking: { type: 'disabled' },
          response_format: { type: 'json_object' },
        }),
      })
      assert(response.ok, 'Local gateway returned HTTP ' + response.status)
      const reply = (chargeTruncation ? repairOutput : result).parse(await response.json())
      const cached = reply.usage.prompt_tokens_details?.cached_tokens
      const cost: Cost = {
        stage, input: reply.usage.prompt_tokens, output: reply.usage.completion_tokens,
        ...(typeof cached === 'number' ? { cachedInput: cached } : {}),
        ms: Math.round(performance.now() - started), model: reply.model,
      }
      record.run(JSON.stringify(cost), lastInsertRowid)
      return { content: reply.choices[0].finish_reason === 'stop' ? reply.choices[0].message.content : '', cost }
    },
  }
}
