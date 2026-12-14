/** Read all three arms once per task. Only a candidate's precomputed tests can give credit. */
import assert from 'node:assert/strict'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { model, openGateway } from '../../live-gateway.ts'
import { checked } from '../../v9/io.ts'
import { json, ledger, mean, sum, tokens } from '../../v9/results.ts'
import { sha } from '../../v9/tasks.ts'
import { arms, cap, choice, directory, history, panel, prepared, prior, prompt, revision } from './protocol.ts'

const [path, mode] = process.argv.slice(2)
assert(path && (mode === 'live' || mode === 'score'))
const dir = directory(path)
const db = join(dir, 'calls.sqlite')
const entries = history()
const tasks = panel()
const { rows } = prepared(tasks, entries).parse(json(join(dir, 'prepared.json')))
const calls = tasks.flatMap((task, i) => {
  const row = rows[i]!
  const offset = i % arms.length
  return [...arms.slice(offset), ...arms.slice(0, offset)].map(arm => {
    const key = i + '-' + arm
    const messages = prompt(task, row[arm].map(index => entries[index]!.quote))
    return { arm, key, messages, file: join(dir, key + '.json'), i }
  })
})

if (mode === 'live') {
  assert(process.env.MINDMEM_V13_LIVE === 'yes')
  const gateway = openGateway(db, 115)
  try {
    for (const { key, messages, file } of calls) {
      if (existsSync(file)) {
        checked(file, 'answer', messages)
        continue
      }
      const reply = await gateway.send(key, 'answer', messages, 16)
      writeFileSync(file, JSON.stringify({ request: sha(JSON.stringify(messages)), ...reply }) + '\n', { flag: 'wx', mode: 0o600 })
    }
  } finally { gateway.close() }
}

const audit = ledger(db)
const outcomes = calls.map(({ arm, key, messages, file, i }) => {
  const row = checked(file, 'answer', messages)
  audit.check(key, row.cost)
  const pick = choice(row.content)
  return { arm, i, invalid: pick === null, pass: pick !== null && rows[i]!.passed[pick], cost: row.cost }
})
const summary = Object.fromEntries(arms.map(arm => {
  const group = outcomes.filter(row => row.arm === arm)
  const correct = group.filter(row => row.pass).length
  return [arm, {
    correct, invalid: group.filter(row => row.invalid).length, calls: group.length,
    retrieved: sum(rows.map(row => row[arm].length)), input: sum(group.map(row => row.cost.input)),
    output: sum(group.map(row => row.cost.output)), meanDS: mean(group.map(row => tokens(row.cost))),
    meanAnswerMs: mean(group.map(row => row.cost.ms)),
  }]
}))
console.log(JSON.stringify({
  model, revision, prior, documents: entries.length, tasks: tasks.length, candidatesTested: rows.length * 3,
  maxNotes: cap, arms: summary, incompleteAttempts: audit.finish(),
}, null, 2))
