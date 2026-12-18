/** Bounded JSON transport and input safety gate for optional client LLM features. */
import type { ModelEndpoint } from './config.ts'
import { memoryAccess } from './intent.ts'

export const safe = (text: string) => memoryAccess(text) === 'learn'

/** Shared bounded JSON transport for the hooks and the synthetic doctor request. */
export async function ask(
  endpoint: ModelEndpoint,
  system: string,
  value: unknown,
  budget: AbortSignal,
): Promise<Record<string, unknown>> {
  const input = JSON.stringify(value)
  if (Buffer.byteLength(input) > 131072 || !safe(input)) return {}
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (endpoint.apiKeyEnv) {
    const token = process.env[endpoint.apiKeyEnv]?.trim()
    if (!token) return {}
    headers.authorization = `Bearer ${token}`
  }
  const body: Record<string, unknown> = {
    model: endpoint.model, temperature: 0, max_tokens: 1024, stream: false,
    response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: system }, { role: 'user', content: input }],
  }
  if (endpoint.disableThinking) body.thinking = { type: 'disabled' }
  const response = await fetch(endpoint.url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.any([budget, AbortSignal.timeout(16000)]),
    headers, body: JSON.stringify(body),
  })
  if (!response.ok || !response.body) return {}
  let data = ''
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  try {
    while (true) {
      const { done, value: chunk } = await reader.read()
      if (done) break
      data += decoder.decode(chunk, { stream: true })
      if (data.length > 65536) return {}
    }
  } finally {
    await reader.cancel()
  }
  const choice = JSON.parse(data + decoder.decode()).choices?.[0]
  if (choice?.finish_reason !== 'stop' || typeof choice.message?.content !== 'string') return {}
  const result: unknown = JSON.parse(choice.message.content)
  return result && typeof result === 'object' && !Array.isArray(result) ? result as Record<string, unknown> : {}
}
