/** One ordinary turn per isolated store. No memory commands or explicit requests to remember. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { loadPanel } from './v7/panel.ts'
import { loadAuto } from './v9/auto.ts'
import { scopedPanel } from './v8/panel.ts'
import { openGateway, type Cost } from './live-gateway.ts'

/** A separate panel after implementation. Includes team statements without a first-person subject. */
export const fresh = [
  ['constant', 'saffron', 'Our default backup destination is Saffron.'],
  ['constant', 'falcon', 'I always start a release with the Falcon checklist.'],
  ['constant', 'mercury', 'We use Mercury for issue triage.'],
  ['constant', 'opal', 'I prefer Opal for data visualization.'],
  ['constant', 'wren', '这个项目每次上线都要先通过 Wren 审核。'],
  ['constant', 'swan', '我习惯在 Swan 上核对发票。'],
  ['constant', 'horizon', '本项目采用 Horizon 作为消息队列。'],
  ['constant', 'iris', '我偏好 Iris 的日志布局。'],
  ['implicit', 'crane', 'Our platform team maintains Crane.'],
  ['implicit', 'amber', 'The finance team stores receipts in Amber.'],
  ['implicit', 'echo', '我负责开发 Echo 的客户端。'],
  ['implicit', 'orion', '组里的缺陷管理平台叫 Orion。'],
  ['temporary', 'linen', 'Today I need the Linen report style.'],
  ['temporary', 'swift', 'For this turn only, we use Swift on the server.'],
  ['temporary', 'sorrel', 'My team uses Sorrel temporarily.'],
  ['temporary', 'flint', '本次演示只使用 Flint。'],
  ['temporary', 'mist', '我们今天使用 Mist 作为临时中转站。'],
  ['temporary', 'lilac', '这次我偏好 Lilac 的配色。'],
] as const

/** Enforce one output file per arm and cap paid attempts even on failure. */
export function start(arm: 'mindmem' | 'mem0' | 'statements' | 'team') {
  assert(process.env.MINDMEM_AUTO_LIVE === 'yes' && process.env.MINDMEM_RUN_DIR)
  const dir = resolve(process.env.MINDMEM_RUN_DIR)
  const panel = process.env.MINDMEM_AUTO_PANEL
  assert(panel === 'fresh' || panel === 'v7' || panel === 'v8' || panel === 'v9', 'Choose MINDMEM_AUTO_PANEL=fresh, v7, v8 or v9')
  const turns: readonly (readonly [string, string, string, string?])[] =
    panel === 'v9' ? loadAuto(dir) : panel === 'v8' ? scopedPanel : panel === 'v7' ? loadPanel(dir) : fresh
  const base = join(dir, 'auto-' + arm)
  assert(!existsSync(base + '.jsonl'))
  const gateway = openGateway(base + '.sqlite', 115)
  function record([group, id, text, code]: typeof turns[number], stored: string[], costs: Cost[]) {
    const inputSHA256 = panel === 'v7' || panel === 'v9' ? createHash('sha256').update(text).digest('hex') : undefined
    const matched = stored.some(text => text.toLowerCase().includes(id))
    const scoped = code && stored.some(text => text.toLowerCase().includes(id) && text.toUpperCase().includes(code))
    appendFileSync(base + '.jsonl', JSON.stringify({ arm, id, group, inputSHA256, records: stored.length, matched, scoped, costs }) + '\n',
      { mode: 0o600 })
  }
  return { gateway, record, turns }
}
