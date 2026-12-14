/** Bilingual reference chains, separate from the public knowledge-update questions. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { userHistory } from './holdout.ts'

const seed = 'ca79c7e036d1cec5d42f8d579d3eaf89'
const hash = (key: string) => createHash('sha256').update(seed + '/' + key).digest('hex')

/** Each project shares 80 turns across six questions. Independent permutations hide row alignment. */
export function linkedTasks() {
  return Array.from({ length: 12 }, (_, project) => {
    const chinese = project % 2 === 1
    const domain = Math.floor(project / 2) % 3
    const ids = Array.from({ length: 24 }, (_, i) => i)
    const permute = (key: string, rows = ids) => rows.toSorted((a, b) =>
      hash(project + '/' + key + '/' + a).localeCompare(hash(project + '/' + key + '/' + b)))
    const numbers = (key: string, series = key) => {
      const codes = ids.map(i => key + '-' + hash(project + '/' + series + '/' + i).slice(0, 6).toUpperCase())
      assert.equal(new Set(codes).size, ids.length)
      return codes
    }
    const first = numbers(['APP', 'DOC', 'SITE'][domain]!)
    const middle = numbers(['SQUAD', 'ED', 'AREA'][domain]!)
    const last = numbers(['PLAY', 'STYLE', 'DEPOT'][domain]!)
    const destinations = [numbers('LOC'), numbers('LOC', 'replacement')]
    const changes = permute('changes').slice(0, 8)
    const locations = ids.map(() => [] as string[])
    const turns: { role: string; content: string }[][] = []
    const dates: string[] = []
    for (const layer of [0, 1, 2, 3]) {
      for (const i of permute('order' + layer, layer === 3 ? changes : ids)) {
        const a = first[i], b = middle[i], c = last[i], d = destinations[Number(layer === 3)]![i]
        const phrases = [
          [`Service ${a} belongs to team ${b}.`, `The runbook for ${b} is ${c}.`, `Runbook ${c} directs support to queue ${d}.`, `The support queue for ${c} has changed to ${d}.`],
          [`服务 ${a} 归 ${b} 小组负责。`, `${b} 小组采用操作手册 ${c}。`, `${c} 手册规定支持请求发往 ${d} 队列。`, `${c} 对应的支持队列已调整为 ${d}。`],
          [`Editorial desk ${b} handles series ${a}.`, `Desk ${b} follows style guide ${c}.`, `The template for guide ${c} is ${d}.`, `Guide ${c} switched to template ${d}.`],
          [`${a} 系列由编辑组 ${b} 负责。`, `编辑组 ${b} 使用排版规范 ${c}。`, `规范 ${c} 对应的模板是 ${d}。`, `规范 ${c} 的模板现已换成 ${d}。`],
          [`Site ${a} is in district ${b}.`, `Depot ${c} serves district ${b}.`, `Use counter ${d} to pick up supplies at ${c}.`, `Pickup for depot ${c} has moved to counter ${d}.`],
          [`站点 ${a} 位于片区 ${b}。`, `${b} 片区的物资由仓库 ${c} 调拨。`, `在仓库 ${c} 领物资要去 ${d} 窗口。`, `仓库 ${c} 已改在 ${d} 窗口发放物资。`],
        ]
        locations[i]![Math.min(layer, 2)] = turns.length + '.0'
        turns.push([{ role: 'user', content: phrases[2 * domain + Number(chinese)]![layer]! }])
        dates.push(new Date(Date.UTC(2025, 0, turns.length)).toISOString().slice(0, 10))
      }
    }
    const { entries } = userHistory(turns)
    assert.equal(entries.length, 80)
    return permute('ask').slice(0, 6).map(i => {
      const a = first[i]
      const question = [
        `Which support queue should I use for service ${a} now?`, `服务 ${a} 现在应该使用哪个支持队列？`,
        `Which template is currently required for series ${a}?`, `${a} 系列现在用哪个排版模板？`,
        `Which counter handles supply pickup for site ${a} now?`, `站点 ${a} 现在要到哪个窗口领物资？`,
      ][2 * domain + Number(chinese)]!
      return { id: 'link-' + project + '-' + i, entries, date: '2025-04-01', dates, question,
        answer: destinations[Number(changes.includes(i))]![i]!, expected: locations[i]! }
    })
  }).flat()
}
