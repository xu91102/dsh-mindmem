/** Frozen LongMemEval-S sample. Only original user text and within-history positions reach retrieval. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

type Turn = { role: string; content: string; has_answer?: boolean }
type Task = {
  question_id: string; question_type: string; question: string; answer: string | number
  question_date: string; haystack_dates: string[]; haystack_sessions: Turn[][]
}

const digest = (s: string | Buffer) => createHash('sha256').update(s).digest('hex')

/** Canonicalize duplicate text at its most recent occurrence in both arms. */
export function userHistory(sessions: Turn[][]) {
  const seen = new Map<string, string>()
  const labels = new Set<string>()
  const entries = sessions.flatMap((turns, i) => turns.flatMap((turn, j) => {
    const quote = turn.content.trim()
    if (turn.role !== 'user' || !quote) return []
    if (turn.has_answer === true) labels.add(quote)
    return [{ id: i + '.' + j, session: String(i), quote }]
  })).reverse().filter(({ id, quote }) => {
    if (seen.has(quote)) return false
    seen.set(quote, id)
    return true
  })
  return { entries, expected: [...labels].map(text => seen.get(text)!) }
}

/** Pin eligible IDs. Temporal and update tasks require labeled user evidence in at least two sessions. */
export function holdout(path: string, split: 'previous' | 'blind' | 'temporal' | 'updates' = 'previous') {
  const data = readFileSync(path)
  assert.equal(digest(data), 'd6f21ea9d60a0d56f34a05b609c79c88a451d2ae03597821ea3d5a9678c3a442')
  const crossSession = split === 'temporal' || split === 'updates'
  const eligible = (JSON.parse(data.toString('utf8')) as Task[])
    .filter(r => !r.question_id.endsWith('_abs') && (crossSession
      ? r.question_type === (split === 'updates' ? 'knowledge-update' : 'temporal-reasoning')
        && r.haystack_sessions.filter(s => s.some(t => t.role === 'user' && t.has_answer === true)).length >= 2
      : r.question_type === 'multi-session'))
    .sort((a, b) => digest(a.question_id).localeCompare(digest(b.question_id)))
  const tasks = crossSession ? eligible : split === 'blind' ? eligible.slice(48) : eligible.slice(0, 48)
  assert.equal(digest(tasks.map(r => r.question_id).join('\n')),
    split === 'updates' ? 'f0de4022c7d05bd334e3d9c7a13a5861d39dc67e8a96386fa37bf085021af84c'
    : split === 'temporal' ? 'd3f96e91c55b87d2ead04e0933ca7f970e66ca77d9b97bef5fe5ae4dfef72119'
    : split === 'blind' ? '9bff2fa7fdd94f8e5adeb0953ff607f8dfc238367b2ee3d4b502ff8e256db052'
      : '1ab4269bb012b47e1b81aa922f62438f9f742d3294620c16200c851a7f79fe3a')
  return tasks.map(task => {
    const { entries, expected } = userHistory(task.haystack_sessions)
    assert(entries.length >= 20 && expected.length > 1)
    return { id: task.question_id, question: task.question, answer: String(task.answer),
      date: task.question_date, dates: task.haystack_dates, entries, expected }
  })
}

/** Recompute both source coverage and the unabridged payload, including every returned turn. */
export function verifyHits(
  { entries, expected }: ReturnType<typeof userHistory>, ids: string[], count: (text: string) => number,
) {
  assert.equal(ids.length, 20)
  assert.equal(new Set(ids).size, 20)
  const texts = new Map(entries.map(r => [r.id, r.quote]))
  const tokens = ids.reduce((total, id) => {
    const text = texts.get(id)
    assert(text)
    return total + count(text)
  }, 0)
  return { recall: expected.filter(id => ids.includes(id)).length / expected.length, tokens }
}

/** The local ranker uses 24 prior tasks for development and a disjoint temporal evaluation. */
export function localTasks(path: string, panel: 'dev24' | 'temporal') {
  return panel === 'dev24' ? holdout(path).slice(0, 24) : holdout(path, panel)
}
