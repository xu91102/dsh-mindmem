/** Source and label preparation for reproducible recall tests on public data. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { holdout } from './holdout.ts'
import panel from './locomo-80.json' with { type: 'json' }

export type Original = { id: string; session: string; quote: string; speaker?: string }
export type Question = { id: string; question: string; expected: string[] }
export type History = { entries: Original[]; tasks: Question[] }
const hash = (x: string) => createHash('sha256').update(x).digest('hex')

function locomo(text: string): History[] {
  assert.equal(hash(text), '79fa87e90f04081343b8c8debecb80a9a6842b76a7aa537dc9fdf651ea698ff4')
  const exclude = new Set(panel.map(row => row.id))
  type Chat = {
    conversation: Record<string, { dia_id: string; speaker: string; text: string }[] | string>
    qa: { category: number; question: string; evidence: string[] }[]
  }
  const chats = JSON.parse(text) as Chat[]
  return chats.slice(3).map(({ conversation, qa }, i) => {
    const entries = Object.entries(conversation).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
      .flatMap(([session, turns]) => Array.isArray(turns) ? turns.map(r => ({
        id: r.dia_id, session, speaker: r.speaker, quote: r.speaker + ': ' + r.text,
      })) : []).reverse()
    const ids = new Set(entries.map(r => r.id))
    const tasks = qa.flatMap((q, j) => {
      const id = 'conv' + (i + 3) + '_q' + j
      if (q.category !== 1 || exclude.has(id)) return []
      const expected = [...new Set(q.evidence.flatMap(s => s.trim().split(/[;\s]+/u)).map(k =>
        k.replace(/^D:?(\d+):(\d+)$/u, (_, a, b) => 'D' + Number(a) + ':' + Number(b))))]
      if (!expected.length || expected.some(k => !ids.has(k))) return []
      return [{ id, question: q.question, expected }]
    })
    return { entries, tasks }
  })
}

/** The prior 48 histories are a regression set. The remaining 73 have disjoint question IDs. */
export function histories(path: string, split: string): History[] {
  if (split === 'locomo') return locomo(readFileSync(path, 'utf8').replaceAll('\r\n', '\n'))
  assert(split === 'previous' || split === 'blind')
  return holdout(path, split).map(({ entries, id, question, expected }) => ({
    entries, tasks: [{ id, question, expected }],
  }))
}
