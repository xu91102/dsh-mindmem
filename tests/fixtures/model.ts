/** Scripted external model for independent headless processes. */
import type { Context } from '@deepseek-ai/cordis'
import { LlmAdapter, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'

import { textResponse, toolCallResponse } from './mock-adapter.ts'

class Fixture extends LlmAdapter {
  async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const seen = JSON.stringify(options.messages)
    if (options.purpose === 'mindmem' && seen.includes('checkedEdits')) {
      const body = options.messages[0]!.content[0]!
      if (body.type !== 'text') throw Error('Missing retention frame')
      const { checkedEdits } = JSON.parse(body.text)
      return yield* textResponse(JSON.stringify({ decision: 'remember', keep: checkedEdits.map((c: { id: number }) => c.id) }))
    }
    if (options.purpose === 'mindmem' && seen.includes('Repair optional strings')) {
      const body = options.messages[0]!.content[0]!
      if (body.type !== 'text') throw Error('Missing repair request')
      const { menu } = JSON.parse(body.text)
      if (menu) return yield* textResponse(JSON.stringify({ picks: menu.filter((r: { edit?: unknown }) => r.edit).map((r: { id: number }) => r.id) }))
    }
    if (seen.includes('Inspection only')) {
      if (options.purpose === 'mindmem') return yield* textResponse('{"decision":"skip","S":[],"V":[],"tau":"No applicable memory"}')
      if (!options.messages.some(m => m.role === 'tool')) return yield* toolCallResponse('look', 'mindmem_inspect', {})
      const warnings = options.messages.filter(m => m.role === 'user' && m.content.some(c => c.type === 'text' && c.text.includes('No successful mindmem_check receipt')))
      if (warnings.length > 1) throw Error('Repeated stop warning')
      return yield* textResponse(warnings.length ? 'UNVERIFIED' : 'UNSUPPORTED CLAIM')
    }
    if (seen.includes('Repair optional strings')) {
      if (options.purpose === 'mindmem') return yield* textResponse('{"decision":"skip","S":[],"V":[],"tau":"Check locally."}')
      if (seen.includes('No successful mindmem_check receipt')) return yield* textResponse('UNEXPECTED WARNING')
      const results = options.messages.filter(m => m.role === 'tool')
      const history = seen.includes('historicalPatch')
      if (seen.includes('Changed profile') && !seen.includes('sameCheck\\":false')) return yield* textResponse('MISSED CHANGE')
      if (seen.includes('Changed profile') && !seen.includes('passes\\":2')) return yield* textResponse('LOST REPLAY')
      const step = results.length
      if (!step) return yield* toolCallResponse('observe', 'mindmem_inspect', {})
      const reply = results.at(-1)!.content[0]
      if (reply?.type !== 'text') throw Error('Missing tool output')
      const result = reply.text
      if (result.startsWith('{"verified":true') && JSON.parse(result).verified === true) return yield* textResponse(history ? 'REUSED' : 'CORRECTED')
      if (step > 3 || !result.includes(history ? 'events' : step === 2 ? 'fault' : 'events')) {
        return yield* textResponse('UNAVAILABLE ' + result.slice(0, 180))
      }
      if (step === 2) return yield* toolCallResponse('again', 'mindmem_inspect', {})
      if (step === 3 && !result.includes('rejected')) return yield* textResponse('NO EVIDENCE')
      return yield* toolCallResponse('check' + step, 'mindmem_check', {
        file: 'subject.py', patch: history
          ? { first: 2, last: 3, replacement: '    if x is not None:\n        return x.strip()' }
          : { first: 2, last: 2, replacement: step === 1 ? '    if x and x.strip():' : '    if x is not None:' },
        hypothesis: { wrongAssumption: history ? 'overlong '.repeat(25) : 'Empty inputs are missing.', appliesWhen: 'Only absent strings should become None.' },
      })
    }
    let text = seen.includes('new module') && seen.includes('reuse the existing command') ? 'RECALLED' : 'ACK'
    if (seen.includes('Atlas?')) {
      // The selector receives three states, followed by two ranked episode IDs.
      if (options.purpose === 'mindmem') text = '{"tau":"Check both sources","S":[],"V":["V4","V5"]}'
      else if (seen.includes('Atlas ships through Cobalt') && seen.includes('Cobalt requires pnpm verify')
        && !seen.includes('Violet headings')) text = 'LINKED'
    } else if (options.purpose === 'mindmem') {
      text = seen.includes('blue labels') ? '{"acknowledgeOnly":true,"decision":"skip","tau":"No applicable memory","S":[],"V":[]}'
        : seen.includes('new module')
        ? '{"tau":"Use relevant evidence","V":[],"S":["S1"]}'
        : '{"tau":"Use relevant evidence","V":[],"S":[],"decision":"store","scope":"durable","remember":{"key":"entry","kind":"decision","cue":"feature","quote":"reuse the existing command"}}'
    }
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text }
    yield { type: 'block-end', index: 0, block: { type: 'text', text } }
    yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

export const name = 'mindmem-model'
export const inject = ['llm']

/** Install the isolated scripted adapter. */
export function apply(ctx: Context): void {
  ctx.llm.registerAdapter(['mindmem-test'], new Fixture())
}
