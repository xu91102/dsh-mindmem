import assert from 'node:assert/strict'
import { type Cost, type Message, openGateway } from '../v38/live-gateway.ts'

export type Send = (messages: Message[], maxTokens?: number, signal?: AbortSignal, chargeTruncation?: boolean) => Promise<{ content: string; cost: Cost }>

/** All adapters share request settings, response validation, a hard cap and a private ledger. */
export function metered(path: string, keepOutages = false) {
  const gateway = openGateway(path, 300, keepOutages)
  const costs: Cost[] = []
  let count = 0
  let failure: unknown
  const send: Send = async (messages, maxTokens = 1024, signal, chargeTruncation) => {
    if (failure) throw failure
    try {
      const result = await gateway.send(String(++count), 'select', messages, maxTokens, signal, chargeTruncation)
      costs.push(result.cost)
      return result
    } catch (error) {
      failure = error
      throw error
    }
  }
  return {
    send, close: gateway.close, costs,
    check() {
      if (failure) throw failure
      assert.equal(count, costs.length, 'unfinished model calls')
    },
  }
}

export const codingPolicy = [
  'Remember stable project facts, standing policies and verified reusable tool workflows across sessions.',
  'Preserve exact component names, commands, paths, environment variables and flags from successful assistant and tool results.',
  'Associate each command with its component and conditions. Prefer the latest correction for each fact.',
  'Omit questions, private details, temporary overrides, unverified suggestions and failed attempts.',
].join(' ')

export interface Comparator {
  add(messages: { role: 'user' | 'assistant'; content: string }[]): Promise<void>
  search(query: string): Promise<string>
  all(): Promise<string>
}

/** Optional SDK dependencies are installed and typechecked separately. One SDK adapter per process. */
export async function comparator(port: number, send: Send): Promise<(id: string, custom?: string) => Comparator> {
  const url = new URL('../v38/mem0/compare.ts', import.meta.url)
  const { connect } = await import(url.href)
  return connect(port, send)
}
