/** Scripted external model for independent headless processes. */
import type { Context } from '@deepseek-ai/cordis'
import { LlmAdapter, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'

class Fixture extends LlmAdapter {
  async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const seen = JSON.stringify(options.messages)
    let text = seen.includes('new module') && seen.includes('reuse the existing command') ? 'RECALLED' : 'ACK'
    if (seen.includes('Atlas?')) {
      // The selector receives three states, followed by two ranked episode IDs.
      if (options.purpose === 'mindmem') text = '{"tau":"Check both sources","S":[],"V":["V4","V5"]}'
      else if (seen.includes('Atlas ships through Cobalt') && seen.includes('Cobalt requires pnpm verify')
        && !seen.includes('Violet headings')) text = 'LINKED'
    } else if (options.purpose === 'mindmem') {
      text = seen.includes('new module')
        ? '{"tau":"Use relevant evidence","V":[],"S":["S1"]}'
        : '{"tau":"Use relevant evidence","V":[],"S":[],"remember":{"key":"entry","kind":"decision","cue":"feature","quote":"reuse the existing command"}}'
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
