/** Paid public-data run. Keep raw responses private and retain each completed answer on resume. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { holdout, localTasks } from './holdout.ts'
import { linkedTasks } from './linked.ts'
import { assessmentInput, readerInput } from './blind-input.ts'
import { openGateway, model, type Cost } from './live-gateway.ts'

const [path, dir, flag] = process.argv.slice(2)
assert(!flag || flag === '--remaining' || flag === '--temporal' || flag === '--dev24' || flag === '--updates' || flag === '--links')
const remaining = flag === '--remaining'
assert(path && dir && process.env.MINDMEM_HOLDOUT_LIVE === 'yes')
const tasks = flag === '--links' ? linkedTasks()
  : flag === '--updates' ? holdout(path, 'updates')
  : flag === '--temporal' || flag === '--dev24'
  ? localTasks(path, flag === '--temporal' ? 'temporal' : 'dev24')
  : holdout(path, remaining ? 'blind' : 'previous')
const engines = ['mindmem', 'mem0'] as const
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const read = (path: string) => readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
const inputs = engines.map(engine => {
  const rows = read(join(dir, (remaining ? 'blind-' : '') + engine + '.jsonl'))
  assert.equal(rows.length, tasks.length)
  return tasks.map((task, i) => {
    const row = remaining ? rows.find(r => r.id === task.id) : rows[i]
    assert(row.id === task.id && (remaining ? row.arm === engine && row.split === 'blind' : row.engine === engine))
    const messages = readerInput(task, z.array(z.string()).parse(row.retrieved))
    return { engine, messages, requestSHA256: hash(JSON.stringify(messages)) }
  })
})
const log = join(dir, 'private.jsonl')
const cache = new Map<string, { content: string; cost: Cost; request: string }>()
if (existsSync(log)) for (const { key, ...result } of read(log)) {
  assert(!cache.has(key) && result.cost.model === model)
  cache.set(key, result)
}
const gateway = openGateway(join(dir, 'reader.sqlite'))
const grading = flag === '--temporal' ? openGateway(join(dir, 'judge.sqlite')) : gateway
async function send(id: string, stage: 'answer' | 'judge', messages: ReturnType<typeof readerInput>) {
  const key = id + '/' + stage
  const request = hash(JSON.stringify(messages))
  const saved = cache.get(key)
  if (saved) {
    assert.equal(saved.request, request)
    return saved
  }
  const reply = await (stage === 'judge' ? grading : gateway).send(id, stage, messages, stage === 'answer' ? 768 : 64)
  appendFileSync(log, JSON.stringify({ key, request, ...reply }) + '\n', { mode: 0o600 })
  return reply
}
const summaries = []
const parallel = flag ? 3 : 1
try {
  for (let start = 0; start < tasks.length; start += parallel) {
    const batch = await Promise.allSettled(tasks.slice(start, start + parallel).map(async (task, offset) => {
      const i = start + offset
      const pair = []
      for (const index of i % 2 ? [1, 0] : [0, 1]) {
        const { engine, messages, requestSHA256 } = inputs[index]![i]!
        const id = engine + '/' + task.id
        const answer = await send(id, 'answer', messages)
        const judge = await send(id, 'judge', assessmentInput(task, answer.content))
        const { correct } = z.strictObject({ correct: z.boolean() }).parse(JSON.parse(judge.content))
        pair.push({ engine, id: task.id, requestSHA256, answerSHA256: hash(answer.content),
          answer: answer.cost, judge: judge.cost, correct })
      }
      return pair
    }))
    for (const result of batch) {
      if (result.status === 'rejected') throw result.reason
      summaries.push(...result.value)
    }
  }
} finally {
  if (grading !== gateway) grading.close()
  gateway.close()
}
writeFileSync(join(dir, 'reader.jsonl'), summaries.map(row => JSON.stringify(row)).join('\n') + '\n', { flag: 'wx', mode: 0o600 })
