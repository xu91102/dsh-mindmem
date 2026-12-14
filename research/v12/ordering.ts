/** Independent follow-up on event ordering. Neither format can modify the main scorecard. */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { assessmentInput } from '../blind-input.ts'
import { model, openGateway, type Message } from '../live-gateway.ts'
import { checked, verdict } from '../v9/io.ts'
import { ledger, mean, tokens } from '../v9/results.ts'
import { sha } from '../v9/tasks.ts'
import { orderedReader, orderingPanel } from './chronology.ts'
import { preciseReader } from './reader.ts'

const [dir, mode] = process.argv.slice(2)
assert(dir && (mode === 'live' || mode === 'score'))
const root = resolve(dir)
const seed = readFileSync(join(root, 'seed'), 'utf8').trim()
assert.equal(seed, JSON.parse(readFileSync(new URL('./summary.json', import.meta.url), 'utf8')).seed)
const panel = orderingPanel(seed + '/ordering')
const output = join(root, 'ordering')
const formats = ['grouped', 'chronological'] as const
type Format = typeof formats[number]
type Stage = 'answer' | 'judge'
const db = (stage: Stage) => join(output, stage + '.sqlite')
const file = (key: string, stage: Stage) => join(output, key + '-' + stage + '.json')

function prompt(i: number, format: Format) {
  const { question, entries } = panel[i]!
  return format === 'grouped'
    ? preciseReader({ entries, questions: [], id: '' }, question, entries.map(r => r.index))
    : orderedReader(entries, question.question)
}

async function phase(stage: Stage, workers: number) {
  const gateway = openGateway(db(stage))
  let next = 0
  let stopped = false
  async function run() {
    while (!stopped && next < panel.length) {
      const i = next++
      for (const format of Math.floor(i / 2) % 2 ? formats.toReversed() : formats) {
        const key = i + '-' + format
        const input = prompt(i, format)
        const messages = stage === 'answer' ? input : assessmentInput(panel[i]!.question,
          checked(file(key, 'answer'), 'answer', input).content)
        const path = file(key, stage)
        if (!existsSync(path)) {
          const result = await gateway.send(key, stage, messages, stage === 'answer' ? 512 : 128)
          writeFileSync(path, JSON.stringify({ request: sha(JSON.stringify(messages)), ...result }) + '\n',
            { mode: 0o600, flag: 'wx' })
        }
        const row = checked(path, stage, messages)
        if (stage === 'judge') verdict.parse(JSON.parse(row.content))
      }
    }
  }
  try {
    const jobs = Array.from({ length: workers }, () => run().catch(error => { stopped = true; throw error }))
    for (const result of await Promise.allSettled(jobs)) if (result.status === 'rejected') throw result.reason
  } finally { gateway.close() }
}

if (mode === 'live') {
  assert(process.env.MINDMEM_V12_LIVE === 'yes')
  mkdirSync(output, { recursive: true, mode: 0o700 })
  await phase('answer', 3)
  await phase('judge', 5)
}

const answers = ledger(db('answer'))
const judges = ledger(db('judge'))
function verify(key: string, stage: Stage, messages: Message[]) {
  const row = checked(file(key, stage), stage, messages)
  const audit = stage === 'answer' ? answers : judges
  audit.check(key, row.cost)
  return row
}
const rows = panel.map(({ question, language }, i) => {
  const evaluate = (format: Format) => {
    const key = i + '-' + format
    const answer = verify(key, 'answer', prompt(i, format))
    const grade = verify(key, 'judge', assessmentInput(question, answer.content))
    const exact = answer.content.trim().toLowerCase() === question.answer.toLowerCase()
    return { exact, correct: verdict.parse(JSON.parse(grade.content)).correct, ds: tokens(answer.cost), judge: tokens(grade.cost) }
  }
  return { language, grouped: evaluate('grouped'), chronological: evaluate('chronological') }
})
function section(subset: typeof rows) {
  const stats = (format: Format) => ({
    correct: subset.filter(r => r[format].correct).length,
    exact: subset.filter(r => r[format].exact).length,
    meanDS: mean(subset.map(r => r[format].ds)),
    judgeDS: mean(subset.map(r => r[format].judge)),
  })
  return {
    questions: subset.length, grouped: stats('grouped'), chronological: stats('chronological'),
    onlyGrouped: subset.filter(r => r.grouped.correct && !r.chronological.correct).length,
    onlyChronological: subset.filter(r => !r.grouped.correct && r.chronological.correct).length,
  }
}
console.log(JSON.stringify({
  model, seed, zh: section(rows.filter(row => row.language === 'zh')), en: section(rows.filter(row => row.language === 'en')),
  combined: section(rows), incompleteAttempts: answers.finish() + judges.finish(),
}, null, 2))
