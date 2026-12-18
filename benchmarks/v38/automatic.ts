/** Run a single isolated extraction arm on the generated V38 messages. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { loadAuto } from './auto.ts'
import { openGateway, type Cost } from './live-gateway.ts'

/** Enforce one output file per arm and cap paid attempts even on failure. */
export function start(arm: 'mem0' | 'mem0-fair' | 'team') {
  assert(process.env.MINDMEM_AUTO_LIVE === 'yes' && process.env.MINDMEM_RUN_DIR)
  const dir = resolve(process.env.MINDMEM_RUN_DIR)
  const turns = loadAuto(dir)
  const base = join(dir, 'auto-' + arm)
  assert(!existsSync(base + '.jsonl'))
  const gateway = openGateway(base + '.sqlite', 115)
  function record([group, id, text, code]: typeof turns[number], stored: string[], costs: Cost[]) {
    const inputSHA256 = createHash('sha256').update(text).digest('hex')
    const matched = stored.some(text => text.toLowerCase().includes(id))
    const scoped = stored.some(text => text.toLowerCase().includes(id) && text.toUpperCase().includes(code))
    appendFileSync(base + '.jsonl', JSON.stringify({ arm, id, group, inputSHA256, records: stored.length, matched, scoped, costs }) + '\n',
      { mode: 0o600 })
  }
  return { gateway, record, turns }
}
