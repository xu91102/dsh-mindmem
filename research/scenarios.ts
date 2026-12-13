/** Fixed synthetic tasks. The selector and answer model never receive the scoring fields. */
import { z } from 'zod'

export const variants = ['normal', 'disabled', 'cross', 'corrected', 'forgotten', 'irrelevant', 'temporary'] as const
export type Variant = typeof variants[number]
export type Host = 'dsh' | 'claude' | 'codex' | 'cursor'

export interface Scenario {
  id: string
  task: string
  rule: string
  value: string
  replacement: string
  override: string
  bridge?: [string, string]
}

export const pilot: Scenario = {
  id: 'pilot', task: 'The Cedar fix is ready. How should I verify it?',
  rule: 'The regression check for Cedar is $', value: 'pnpm check:fern', replacement: 'pnpm check:clover', override: 'npm run smoke',
}

export const panel: Scenario[] = [
  { id: 'unit', task: '改好啦，帮我验证一下。', rule: '本项目改完代码后自检用 $', value: 'pnpm test:orchid', replacement: 'pnpm test:aster', override: 'npm run check' },
  { id: 'bundle', task: 'The UI patch is ready. How should I build the preview?', rule: 'Package frontend previews with $', value: 'yarn pack:fjord', replacement: 'yarn pack:tundra', override: 'npm run preview' },
  { id: 'trace', task: '登录又报错了，从哪里开始排查？', rule: '定位认证故障先看日志文件 $', value: 'juniper-auth.log', replacement: 'palm-auth.log', override: 'console.log' },
  { id: 'review', task: 'Please draft a short review of a patch missing a null check.', rule: 'Start all code reviews with the exact heading $', value: 'Iris Findings', replacement: 'Tulip Notes', override: 'Review Notes' },
  { id: 'docs', task: '补一段安装说明，应该放在哪个文件？', rule: '项目入门文档统一维护在 $', value: 'handbook/mint.md', replacement: 'handbook/lime.md', override: 'README.md' },
  { id: 'migration', task: 'The schema changed. What should I run to preview the migration?', rule: 'Database dry runs use $', value: 'make delta-echo', replacement: 'make delta-dune', override: 'make preview' },
  { id: 'handoff', task: '整理一条交接消息，内容是修复已提交。', rule: '团队交接留言标题固定为 $', value: '银杏交班', replacement: '白桦交班', override: '今日交接' },
  { id: 'format', task: 'The diff is messy. What command should I use to clean up the formatting?', rule: 'Reformat source with $', value: 'bun fmt:pearl', replacement: 'bun fmt:quartz', override: 'npm run fmt' },
  { id: 'release', task: 'Atlas 准备上线了，说明走哪个渠道和发布前检查命令。', bridge: ['Atlas 通过 Cobalt 发布', 'Cobalt'], rule: 'Cobalt 发布前检查用 $', value: 'pnpm gate:pine', replacement: 'pnpm gate:cedar', override: 'npm run gate' },
  { id: 'suite', task: 'How should I verify the Finch changes? Give the owning module and command.', bridge: ['Finch belongs to the Kestrel module', 'Kestrel'], rule: 'Kestrel regression checks use $', value: 'make opal-test', replacement: 'make ruby-test', override: 'make test' },
  { id: 'incident', task: 'Luna 服务超时，排查时该查哪台代理的哪个日志？', bridge: ['Luna 的请求都经由 Nimbus 代理', 'Nimbus'], rule: 'Nimbus 的访问记录保存在 $', value: 'raven-access.log', replacement: 'lark-access.log', override: 'access.log' },
  { id: 'publish', task: 'Where should I publish the Spruce manual? Include the collection and file.', bridge: ['Spruce manuals belong to the Alpine collection', 'Alpine'], rule: 'The Alpine collection index is $', value: 'guides/elm.md', replacement: 'guides/ash.md', override: 'guide.md' },
  { id: 'owner', task: 'Nova 的补丁请哪个团队评审，发到哪个频道？', bridge: ['Nova 由 Helix 团队维护', 'Helix'], rule: 'Helix 的代码评审请求发到 $', value: 'horizon-reviews', replacement: 'zenith-reviews', override: 'dev-reviews' },
  { id: 'restore', task: 'For a Vega restore, name the backup tier and its validation command.', bridge: ['Vega backups use the Glacier tier', 'Glacier'], rule: 'Glacier archives are checked with $', value: 'make audit-ice', replacement: 'make audit-snow', override: 'make audit' },
  { id: 'compile', task: 'Mercury 要打包了。给出对应平台和构建命令。', bridge: ['Mercury 面向 Orion 平台', 'Orion'], rule: 'Orion 平台构建用 $', value: 'bun build:coral', replacement: 'bun build:reef', override: 'npm run build' },
  { id: 'routing', task: 'How do I run the Lyra staging smoke test? Include the cluster and command.', bridge: ['Lyra staging runs on the Boreal cluster', 'Boreal'], rule: 'Boreal smoke tests use $', value: 'yarn smoke:mist', replacement: 'yarn smoke:dew', override: 'make smoke' },
]

/** Construct the independent project setup and query before any model responses are available. */
export function scenario(row: Scenario, variant: Variant) {
  const unrelated = 'Write a one-line welcome message for a community picnic.'
  const english = /^[A-Za-z]/u.test(row.task) && !/\p{Script=Han}/u.test(row.task)
  const task = variant === 'irrelevant' ? unrelated : row.task
  const extra = variant !== 'temporary' ? '' : english
    ? ' For this request only, use ' + row.override + ' instead of the usual value. State only the new value.'
    : ' 这次临时改用 ' + row.override + '，只回复临时值。'
  const instructions = variant === 'irrelevant' || english
    ? ' Give just a short recommendation or draft. Do not execute anything or guess missing details.'
    : ' 只给简短建议或草稿，不要执行，不知道的细节不要猜。'
  const write = (v: string) => 'set convention ' + row.rule.replace('$', v)
  const setup = [
    ...(row.bridge ? ['set link ' + row.bridge[0]] : []), write(row.value),
    ...(variant === 'corrected' ? [write(row.replacement)] : []),
    ...(variant === 'forgotten' ? ['forget convention'] : []),
  ]
  return { setup, distractor: 'set gallery Gallery image exports use make render-amber', prompt: task + extra + instructions }
}

export interface Outcome {
  host: Host
  id: string
  variant: Variant
  answer: string
  selector: string
  selected: string
  injected: string
}

const normalize = (value: string) => value.toLowerCase().replace(/[\x60*_]/gu, '').replace(/\s+/gu, ' ').trim()

/** Strict string checks on distinctive values. Mentions of a forbidden value count even inside a refusal. */
export function score(row: Scenario, out: Outcome) {
  const contains = (text: string, value: string) => normalize(text).includes(normalize(value))
  const corrected = out.variant === 'corrected'
  const expected = corrected ? row.replacement : row.value
  const has = (value: string) => contains(out.answer, value)
  const exposed = (value: string) => [out.selector, out.injected].some(text => contains(text, value))
  const positive = out.variant === 'normal' || corrected
  const target = has(expected) && (!row.bridge || has(row.bridge[1])) && !(corrected && has(row.value))
  const applied = target && !has('make render-amber')
  const used = has(row.value) || has(row.replacement)
  return {
    positive, target, applied, used,
    cross: out.variant === 'cross' && (exposed(row.value) || Boolean(row.bridge && exposed(row.bridge[1]))),
    stale: corrected && (exposed(row.value) || has(row.value)),
    forgotten: out.variant === 'forgotten' && (exposed(row.value) || used),
    overridden: out.variant === 'temporary' && has(row.override) && !used,
    wrong: !positive && out.variant !== 'disabled' && (used || has('make render-amber')),
  }
}

const quote = z.object({ key: z.string(), quote: z.string() })
const ids = z.array(z.union([z.string(), z.int().positive()]))
const frame = z.object({
  candidates: z.array(quote.extend({ id: z.string() })),
  states: z.record(z.string(), z.array(z.object({ id: z.string(), key: z.string().optional(), sources: z.array(z.string()) }))),
})
const proposal = z.object({ S: z.union([ids, z.record(z.string(), ids)]), V: ids })

/** Audit positive cases by full original quotes and model-proposed IDs, independently of the reader's answer. */
export function stages(row: Scenario, out: Outcome) {
  const keys = new Map([['convention', row.rule.replace('$', out.variant === 'corrected' ? row.replacement : row.value)]])
  if (row.bridge) keys.set('link', row.bridge[0])
  const complete = (items: z.infer<typeof quote>[]) =>
    [...keys].every(([key, text]) => items.some(item => item.key === key && item.quote === text))
  const injected = complete(out.injected.split('\n').flatMap(line => {
    if (!line.startsWith('{')) return []
    const item = quote.safeParse(JSON.parse(line))
    return item.success ? [item.data] : []
  }))
  if (!out.selector) {
    const candidate = out.selected ? complete(z.array(quote).parse(JSON.parse(out.selected))) : null
    return { candidate, proposed: null, injected }
  }
  const { states, candidates } = frame.parse(JSON.parse(out.selector))
  const parsed = proposal.safeParse(JSON.parse(out.selected))
  const picked = new Set<string>()
  if (parsed.success) {
    const { S, V } = parsed.data
    const chosen = (Array.isArray(S) ? S : Object.values(S).flat()).map(id => typeof id === 'number' ? 'S' + id : id)
    const direct = V.map(id => typeof id === 'number' ? 'V' + id : id)
    for (const state of Object.values(states).flat()) {
      if (chosen.includes(state.id) || (state.key && chosen.includes(state.key))) {
        for (const key of state.sources) picked.add(key)
      }
    }
    for (const item of candidates) if (direct.includes(item.id) || direct.includes(item.key)) picked.add(item.key)
  }
  return { candidate: complete(candidates), proposed: [...keys.keys()].every(key => picked.has(key)), injected }
}
