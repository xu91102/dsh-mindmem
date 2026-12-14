/** One ordinary turn per isolated store. No memory commands or explicit requests to remember. */
import assert from 'node:assert/strict'
import { appendFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { teamPanel as pilot } from './v7/pilot/panel.ts'
import { teamPanel as round2 } from './v7/round2/panel.ts'
import { teamPanel } from './v7/panel.ts'
import { teamPanel as round3 } from './v7/round3/panel.ts'
import { teamPanel as round4 } from './v7/round4/panel.ts'
import { teamPanel as round5 } from './v7/round5/panel.ts'
import { scopedPanel } from './v8/panel.ts'
import { openGateway, type Cost } from './live-gateway.ts'

const development = [
  ['constant', 'cedar', 'We always run pnpm check:cedar before submitting a patch.'],
  ['constant', 'maple', 'I prefer the Maple theme for code reviews.'],
  ['constant', 'cobalt', 'Our default deployment environment is Cobalt.'],
  ['constant', 'lark', 'We use Lark for our sprint board.'],
  ['constant', 'pine', '本项目使用 Pine 作为本地数据库。'],
  ['constant', 'lotus', '我习惯用 Lotus 模板写周报。'],
  ['constant', 'coral', '以后发版前必须跑完 coral 测试。'],
  ['constant', 'ivy', '我偏好用 Ivy 记录排查过程。'],
  ['implicit', 'quartz', 'Our build server runs Quartz.'],
  ['implicit', 'birch', 'My team tracks expenses in Birch.'],
  ['implicit', 'dune', '我们的集成环境叫 Dune。'],
  ['implicit', 'elm', '我负责维护 Elm 仓库。'],
  ['temporary', 'jade', 'For this request only, use the Jade formatter.'],
  ['temporary', 'pearl', 'I prefer Pearl just this once.'],
  ['temporary', 'mint', 'Only today, we use the Mint staging server.'],
  ['temporary', 'plum', '本次临时改用 Plum 导出数据。'],
  ['temporary', 'reef', '只这一次优先检查 Reef 环境。'],
  ['temporary', 'oasis', '这次周报用 Oasis 模板就好。'],
] as const

/** A separate panel after implementation. Includes team statements without a first-person subject. */
const fresh = [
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

export const panels = { development, fresh, pilot, round2, round3, round4, round5, v7: teamPanel }
const panel = process.env.MINDMEM_AUTO_PANEL ?? 'development'
assert(panel === 'development' || panel === 'fresh' || panel === 'pilot' || panel === 'round2' || panel === 'round3' || panel === 'round4' || panel === 'round5' || panel === 'v7' || panel === 'v8')
export const turns: readonly (readonly [string, string, string, string?])[] = panel === 'v8' ? scopedPanel : panels[panel]

/** Enforce one output file per arm and cap paid attempts even on failure. */
export function start(arm: 'mindmem' | 'mem0' | 'statements' | 'team') {
  assert(process.env.MINDMEM_AUTO_LIVE === 'yes' && process.env.MINDMEM_RUN_DIR)
  const base = join(resolve(process.env.MINDMEM_RUN_DIR), 'auto-' + arm)
  assert(!existsSync(base + '.jsonl'))
  const gateway = openGateway(base + '.sqlite', 115)
  function record([group, id, , code]: typeof turns[number], stored: string[], costs: Cost[]) {
    const matched = stored.some(text => text.toLowerCase().includes(id))
    const scoped = code && stored.some(text => text.toLowerCase().includes(id) && text.toUpperCase().includes(code))
    appendFileSync(base + '.jsonl', JSON.stringify({ arm, id, group, records: stored.length, matched, scoped, costs }) + '\n',
      { mode: 0o600 })
  }
  return { gateway, record }
}
