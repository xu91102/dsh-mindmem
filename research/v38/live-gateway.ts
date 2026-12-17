/** Explicit live-test adapter. Only the isolated synthetic runner uses this transport. */
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'

const onDevice = process.env.MINDMEM_LOCAL_REPAIR_STUDY === 'yes'
const revision = process.env.MINDMEM_REVISION_STUDY === 'yes'
export const model = revision ? 'workbuddy/hy4flash-free' : onDevice ? 'Qwen3-4B-Instruct-2507-Q4_K_M' : 'workbuddy/deepseek-v4.1-flash'
export type Message = { role: 'system' | 'user'; content: string }
export type Cost = { stage: 'select'; input: number; output: number; cachedInput?: number; ms: number; model: string;
  unavailable?: 'timeout' | 'gateway'; truncated?: true; reasoning?: number }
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
const reasoningTokens = z.int().nonnegative().nullish()
const revisionOutput = result.extend({
  choices: z.tuple([z.discriminatedUnion('finish_reason', [
    z.object({ finish_reason: z.literal('stop'), message: z.object({ content: z.string() }) }),
    z.object({ finish_reason: z.literal('length') }),
  ])]),
  usage: result.shape.usage.extend({
    reasoning_tokens: reasoningTokens,
    completion_tokens_details: z.object({ reasoning_tokens: reasoningTokens }).nullish(),
  }),
})

/** Reserve each attempt before sending, including a timeout or malformed response. Never retry silently. */
export function openGateway(path: string, limit: 115 | 300 = 300, keepOutages = false) {
  const apiKey = onDevice ? process.env.MINDMEM_LLAMA_KEY : process.env.MAGPIE_GATEWAY_KEY
  const local = process.env.MINDMEM_LOCAL_GATEWAY === 'yes' && process.env.MINDMEM_REPAIR_COHORT === 'path'
    && process.env.MINDMEM_REPAIR_LIVE === 'yes'
  assert((apiKey || local) && process.env.MINDMEM_SYNTHETIC_LIVE === 'yes')
  if (onDevice) assert(local && apiKey && !process.env.MAGPIE_GATEWAY_KEY && process.env.MINDMEM_WITNESS_STUDY === 'yes')
  if (revision) assert(local && !onDevice && !process.env.MINDMEM_TRANSFER_INPUTS && process.env.MINDMEM_WITNESS_STUDY === 'yes')
  const url = onDevice ? 'http://127.0.0.1:48627/v1/chat/completions' : 'http://127.0.0.1:3425/v1/chat/completions'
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
      const timeout = AbortSignal.timeout(revision ? 120000 : onDevice ? 180000 : 60000)
      const unavailable = (reason: NonNullable<Cost['unavailable']>) => {
        // A zero records no reported usage. Never use this ledger to infer billing for a failed request.
        const cost: Cost = { stage, model, input: 0, output: 0, ms: Math.round(performance.now() - started), unavailable: reason }
        record.run(JSON.stringify(cost), lastInsertRowid)
        return { content: '', cost }
      }
      const response = await fetch(url, {
        method: 'POST', redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: 'Bearer ' + apiKey } : {}) },
        body: JSON.stringify({
          model, messages, stream: false, temperature: 0, max_tokens: revision ? 4096 : maxTokens, ...(onDevice ? {} : { thinking: { type: 'disabled' } }),
          response_format: { type: 'json_object' },
        }),
      }).catch(error => {
        if (keepOutages && local && (timeout.aborted || signal?.aborted)) return
        throw error
      })
      if (!response) return unavailable('timeout')
      if (keepOutages && local && [502, 503, 504].includes(response.status)) {
        await response.body?.cancel()
        return unavailable('gateway')
      }
      assert(response.ok, 'Local gateway returned HTTP ' + response.status)
      const reply = (revision ? revisionOutput : chargeTruncation ? repairOutput : result).parse(await response.json())
      const cached = reply.usage.prompt_tokens_details?.cached_tokens
      const reasoning = 'reasoning_tokens' in reply.usage || 'completion_tokens_details' in reply.usage
        ? reply.usage.completion_tokens_details?.reasoning_tokens ?? reply.usage.reasoning_tokens : undefined
      const choice = reply.choices[0]
      const cost: Cost = {
        stage, input: reply.usage.prompt_tokens, output: reply.usage.completion_tokens,
        ...(typeof cached === 'number' ? { cachedInput: cached } : {}),
        ...(typeof reasoning === 'number' ? { reasoning } : {}),
        ...(revision && choice.finish_reason === 'length' ? { truncated: true } : {}),
        ms: Math.round(performance.now() - started), model: reply.model,
      }
      record.run(JSON.stringify(cost), lastInsertRowid)
      return { content: choice.finish_reason === 'stop' ? choice.message.content : '', cost }
    },
  }
}
