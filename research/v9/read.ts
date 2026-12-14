/** Paired live answers and blind grading. No completed answer or decision is replaced on resume. */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { assessmentInput } from '../blind-input.ts'
import { openGateway, type Message } from '../live-gateway.ts'
import { reader as originalReader } from './input.ts'
import { conciseReader } from '../v10/reader.ts'
import { freshOrder } from '../v10/panel.ts'
import { arms, checked, loadRank, verdict } from './io.ts'
import { order, sha } from './tasks.ts'

const [dir, workers = '4', version = 'v9'] = process.argv.slice(2)
assert(dir && process.env.MINDMEM_HOLDOUT_LIVE === 'yes' && /^[1-8]$/u.test(workers))
const root = resolve(dir)
assert(version === 'v9' || version === 'v10')
const study = version
const histories = study === 'v10' ? freshOrder(root) : order(root)
const reader = study === 'v10' ? conciseReader : originalReader
const out = join(root, 'responses')
mkdirSync(out, { recursive: true, mode: 0o700 })
const gates = new Map<string, ReturnType<typeof openGateway>>()

async function call(i: number, key: string, stage: 'answer' | 'judge', messages: Message[]) {
  const path = join(out, key + '-' + stage + '.json')
  if (!existsSync(path)) {
    const db = join(root, stage + '-' + Math.floor(i / 50) + '.sqlite')
    if (!gates.has(db)) gates.set(db, openGateway(db))
    const result = await gates.get(db)!.send(key, stage, messages, stage === 'answer' ? 512 : 128)
    writeFileSync(path, JSON.stringify({ request: sha(JSON.stringify(messages)), ...result }) + '\n',
      { mode: 0o600, flag: 'wx' })
  }
  return checked(path, stage, messages).content
}

let next = 0
let stopped = false
const tasks = histories.flatMap((h, i) => h.questions.map((task, j) => ({ h, i, j, task })))
async function run() {
  while (!stopped && next < tasks.length) {
    const n = next++
    const { h, i, j, task } = tasks[n]!
    const start = Date.now()
    while (!existsSync(join(root, 'ranks', i + '.json'))) {
      if (stopped) return
      assert(Date.now() - start < 600000, 'Rank not available. Resume after ranking.')
      await delay(500)
    }
    const ranks = loadRank(root, i, h, study)
    for (const engine of n % 2 ? arms.toReversed() : arms) {
      const key = [i, j, engine].join('-')
      const answer = await call(i, key, 'answer', reader(h, task, ranks[engine].ranks[j]!.selected))
      const grade = await call(i, key, 'judge', assessmentInput(task, answer))
      verdict.parse(JSON.parse(grade))
    }
  }
}
try {
  const jobs = Array.from({ length: Number(workers) }, () => run().catch(error => { stopped = true; throw error }))
  const results = await Promise.allSettled(jobs)
  for (const r of results) if (r.status === 'rejected') throw r.reason
} finally { for (const gateway of gates.values()) gateway.close() }
