import { createHash } from 'node:crypto'
import { calendarLayout } from '../src/calendar.ts'
import { expect, it } from 'vitest'

function shuffle<T>(rows: T[], key: string) {
  return rows.map((row, i) => ({ row, hash: createHash('sha256').update(key + '/' + i).digest('hex') })).sort((a, b) => a.hash.localeCompare(b.hash)).map(r => r.row)
}

/** Create independent paired project histories with the earlier name balanced within each language. */
function orderingPanel(seed: string) {
  const roots = 'Aster Bell Clover Dove Elm Frost Grove Hazel Ivy Kiwi Linden Maple Nova Oak Pine Rose Shell Teal Vine Walnut'.split(' ')
  const endings = 'brook burn cliff crest gate harbor holm mill point view'.split(' ')
  const names = shuffle(roots.flatMap(root => endings.map(e => root + e)), seed + '/names')
  const events = [
    ['started design', '启动设计'], ['completed a prototype', '完成原型'], ['began a trial', '开始试点'],
    ['passed review', '通过评审'], ['went live', '正式上线'], ['finished handover', '完成交接'],
  ] as const
  const positions = Array.from({ length: 50 }, (_, i) => i < 25)
  const first = [shuffle(positions, seed + '/en'), shuffle(positions, seed + '/zh')]
  return Array.from({ length: 100 }, (_, i) => {
    const language = i % 2 ? 'zh' : 'en'
    const en = language === 'en'
    const pair = names.slice(i * 2, i * 2 + 2)
    const days = shuffle(Array.from({ length: 400 }, (_, n) => n), seed + '/dates/' + i)
    const entries = pair.flatMap((name, k) =>
      days.slice(6 * k, 6 * k + 6).sort((a, b) => a - b).map((day, j) => ({
        date: new Date(Date.UTC(2024, 8, 1 + day)).toISOString().slice(0, 10),
        quote: name + (en ? ' ' + events[j]![0] + '.' : ' ' + events[j]![1] + '。'),
        session: String(day), index: k * 6 + j,
      })))
    const event = Math.floor(i / 2) % events.length
    const earlier = entries[event]!.date < entries[event + 6]!.date ? 0 : 1
    const start = first[i % 2]![Math.floor(i / 2)]!
    const a = start ? earlier : 1 - earlier
    const action = events[event]![en ? 0 : 1]
    const text = en ? 'Which project ' + action + ' first, ' + pair[a] + ' or ' + pair[1 - a] + '?'
      : pair[a] + ' 和 ' + pair[1 - a] + ' 哪个项目先' + action + '？'
    entries.sort((x, y) => y.date.localeCompare(x.date))
    const expected = entries.flatMap((row, j) => row.index % 6 === event ? [j] : [])
    entries.forEach((e, j) => { e.index = j })
    const question = { question: text, answer: pair[earlier]!, expected }
    return { language, first: start, entries, question }
  })
}

it('pairs both ordering prompts with all events and balances language and answer position', () => {
  const rows = orderingPanel('14'.repeat(16))
  expect(rows.length).toBe(100)
  expect(new Set(rows.map(row => row.question.question)).size).toBe(100)
  for (const language of ['zh', 'en']) {
    const group = rows.filter(row => row.language === language)
    expect(group.length).toBe(50)
    expect(group.filter(row => row.first).length).toBe(25)
  }
  for (const row of rows) {
    expect(row.entries.length).toBe(12)
    const [one, two] = row.question.expected.map(k => row.entries[k]!).sort((a, b) => a.date.localeCompare(b.date))
    expect(one!.quote).toContain(row.question.answer)
    expect(two!.quote).not.toContain(row.question.answer)
  }
})

it('recognizes both languages of ordering questions when quotes give explicit dates', () => {
  for (const row of orderingPanel('a3'.repeat(16))) {
    const texts = row.entries.map(e => e.date + ' ' + e.quote)
    const indices = calendarLayout(row.question.question, texts)?.order
    expect(indices?.map(i => texts[i])).toEqual(texts.toSorted())
  }
})
