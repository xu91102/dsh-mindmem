/** Regenerate the held-out public sample and the bilingual time and revision histories. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const sha = (s: string) => createHash('sha256').update(s).digest('hex')
export type Entry = { quote: string; date: string; session: string; index: number }
export type Question = { group: 'public' | 'time' | 'updates'; question: string; answer: string; expected: number[] }
export type History = { id: string; entries: Entry[]; questions: Question[] }

export function shuffle<T>(rows: T[], key: string) {
  return rows.map((row, i) => ({ row, hash: sha(key + '/' + i) })).sort((a, b) => a.hash.localeCompare(b.hash)).map(r => r.row)
}

export function publicSet(root: string, seed: string, earlierSeeds: readonly string[] = []): History[] {
  const file = readFileSync(join(root, 'hot.jsonl'), 'utf8')
  assert.equal(sha(file), '2b505c3bc6f6351e8356a36eb5f70d70eb93a469144ad20e922ca8e6db26e37d')
  // The first block was used for development. Exclude its questions even if an ID differs.
  const all = file.trim().split('\n')
  const [excludeSeed, ...later] = earlierSeeds
  const shuffled = shuffle(all, excludeSeed ?? seed)
  const excluded = new Set<string>(shuffled.slice(0, 200).map(line => JSON.parse(line).question))
  const holdout = shuffled.slice(200).filter(line => !excluded.has(JSON.parse(line).question)).slice(0, 200)
  const previous = [...shuffled.slice(0, 200), ...holdout]
  // V9 and V10 each reserved a development block. Later studies used one public block each.
  for (const [index, prior] of later.entries()) {
    previous.push(...freshPublic(shuffle(all, prior), previous, index === 0 ? 400 : 200))
  }
  const lines = later.length ? freshPublic(shuffle(all, seed), previous, 200)
    : excludeSeed ? freshPublic(shuffle(all, seed), previous, 400).slice(200) : holdout
  return lines.map(line => {
    const { id, question, answer, entries, expected }: {
      id: string; question: string; answer: string; entries: { quote: string; date: string }[]; expected: number[]
    } = JSON.parse(line)
    return {
      id, entries: entries.map((e, index) => ({ ...e, session: e.quote.split(':')[0]!, index })),
      questions: [{ group: 'public', question, answer, expected }],
    }
  })
}

/** Exclude earlier question texts, IDs and exact labeled source sentences before sampling. */
function freshPublic(shuffled: string[], previous: string[], count: number) {
  const questions = new Set<string>()
  const ids = new Set<string>()
  const evidence = new Set<string>()
  const selected: string[] = []
  for (const [index, line] of [...previous, ...shuffled].entries()) {
    const { id, question, expected, entries } = JSON.parse(line)
    const labels = (expected as number[]).map(i => entries[i].quote as string)
    if (index >= previous.length) {
      if (questions.has(question) || ids.has(id) || labels.some(label => evidence.has(label))) continue
      selected.push(line)
    }
    questions.add(question)
    ids.add(id)
    for (const label of labels) evidence.add(label)
    if (selected.length === count) break
  }
  assert.equal(selected.length, count)
  return selected
}

const names = 'Aquila Boreal Cobalt Deneb Ember Fjord Galena Helix Indigo Jasper Karst Lagoon Marble Nectar Orion Poppy Raven Sierra Topaz Umber Vega Zephyr'.split(' ')
const places = 'Athens Belfast Calgary Dresden Essen Fresno Granada Hanoi Jakarta Kobe Lisbon Miami Nagoya Oxford Prague Rennes Sofia Tunis Utrecht Valencia'.split(' ')

/** Each history has six projects with independent timelines and three later corrections. */
export function timelines(seed: string, subjects?: (index: number) => { offices: string[]; names: string[] }): History[] {
  return Array.from({ length: 50 }, (_, i) => {
    const id = 'office-' + i
    const key = seed + '/' + id
    const lang = (en: string, zh: string) => i % 2 ? zh : en
    const vocabulary = subjects?.(i)
    const offices = vocabulary?.offices ?? shuffle(places, key + 'locations')
    const entries: Entry[] = []
    const schedule = shuffle(Array.from({ length: 360 }, (_, d) => d), key + 'dates')
    const projects = (vocabulary?.names ?? shuffle(names, key)).slice(0, 6).map((name, j) => {
      const [a, b, c, d, e, f] = schedule.slice(j * 6, j * 6 + 6).sort((x, y) => x - y) as [number, number, number, number, number, number]
      const [old, current, backup] = offices.slice(3 * j, 3 * j + 3) as [string, string, string]
      function turn(day: number, quote: string) {
        const date = new Date(Date.UTC(2025, 0, 1 + day)).toISOString().slice(0, 10)
        const entry = { date, quote, session: String(day), index: -1 }
        entries.push(entry)
        return entry
      }
      const start = turn(a, lang('We kicked off the ' + name + ' project.', '我们正式启动了 ' + name + ' 项目。'))
      const initial = turn(b, lang('The primary office for ' + name + ' is ' + old + '.', name + ' 的主要办公室设在 ' + old + '。'))
      const pilot = turn(c, lang('The pilot for ' + name + ' began today.', name + ' 今天开始试运行。'))
      turn(d, lang('We are considering ' + backup + ' for a ' + name + ' field trip.', '我们考虑去 ' + backup + ' 做 ' + name + ' 的实地调研。'))
      const update = turn(e, lang(name + ' has moved its primary office to ' + current + '.', name + ' 的主要办公室已经迁到 ' + current + '。'))
      const rollout = turn(f, lang('Today we completed the full rollout of ' + name + '.', '今天我们完成了 ' + name + ' 的全面上线。'))
      return { name, old, current, start, pilot, rollout, initial, update, a, c, f }
    })
    entries.sort((a, b) => b.date.localeCompare(a.date))
    entries.forEach((entry, index) => { entry.index = index })
    const [p, q, r, s, t, u] = projects as [typeof projects[number], ...typeof projects]
    assert(q && r && s && t && u)
    const questions: Question[] = []
    function add(group: Question['group'], question: string, answer: string, ...gold: Entry[]) {
      questions.push({ group, question, answer, expected: gold.map(row => row.index) })
    }
    add('time', lang('How many days elapsed between kickoff and the pilot of ' + p.name + '?',
      p.name + ' 从项目启动到开始试运行相隔几天？'), String(p.c - p.a), p.start, p.pilot)
    add('time', lang('Which finished full rollout first, ' + q.name + ' or ' + r.name + '?',
      q.name + ' 和 ' + r.name + ' 哪个先完成全面上线？'), q.f < r.f ? q.name : r.name, q.rollout, r.rollout)
    add('time', lang('How many days passed between the ' + s.name + ' pilot and full rollout?',
      s.name + ' 从开始试运行到全面上线经过多少天？'), String(s.f - s.c), s.pilot, s.rollout)
    add('updates', lang('Where was the primary office of ' + t.name + ' originally, and where is it now?',
      t.name + ' 的主要办公室最初和现在分别在哪里？'), t.old + ' → ' + t.current, t.initial, t.update)
    add('updates', lang('Which cities currently host the primary offices of ' + u.name + ' and ' + r.name + ' respectively?',
      u.name + ' 和 ' + r.name + ' 目前的主要办公室分别在哪两个城市？'), u.current + ', ' + r.current, u.update, r.update)
    add('updates', lang('Where is the primary office now for the project that was originally based in ' + q.old + '?',
      '最初主要办公室设在 ' + q.old + ' 的那个项目现在的主要办公室在哪？'), q.current, q.initial, q.update)
    return { id, entries, questions }
  })
}

export function histories(root: string) {
  const seed = readFileSync(join(root, 'seed'), 'utf8').trim()
  assert.match(seed, /^[a-f0-9]{32}$/u)
  const all = [...publicSet(root, seed), ...timelines(seed)]
  assert.equal(new Set(all.map(r => r.id)).size, 250)
  return all
}

/** Five balanced blocks. A history stays together for indexing and model calls. */
export function order(root: string, rows = histories(root)) {
  return Array.from({ length: 50 }, (_, i) => [rows[200 + i]!, ...rows.slice(i * 4, i * 4 + 4)]).flat()
}
