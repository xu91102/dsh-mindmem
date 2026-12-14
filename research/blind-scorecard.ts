/** Rebuild the paired retrieval scores from complete, unabridged turns and verify the reader inputs. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getEncoding } from 'js-tiktoken'
import { z } from 'zod'
import { readerInput } from './blind-input.ts'
import { holdout, verifyHits } from './holdout.ts'
import { model } from './live-gateway.ts'

const [path, dir = '', flag] = process.argv.slice(2)
assert(path && dir && !dir.startsWith('--') && (!flag || flag === '--retrieval-only'),
  'Usage: node research/blind-scorecard.ts <long> <private-run-directory> [--retrieval-only]')
const tasks = holdout(path)
const encoding = getEncoding('o200k_base')
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const engines = ['mindmem', 'mem0'] as const
const identity = { engine: z.enum(engines), id: z.string() }
const ms = z.int().nonnegative()
const ranking = z.strictObject({ ...identity, retrieved: z.array(z.string()).length(20), indexMs: ms, queryMs: ms })
const cost = z.strictObject({ model: z.literal(model), ms, input: z.int().positive(), output: z.int().positive() })
const result = z.strictObject({
  ...identity, requestSHA256: z.hash('sha256'), answerSHA256: z.hash('sha256'), correct: z.boolean(),
  answer: cost.extend({ stage: z.literal('answer') }), judge: cost.extend({ stage: z.literal('judge') }),
})
function read<T>(file: string, schema: z.ZodType<T>, n: number) {
  const rows = readFileSync(join(dir, file + '.jsonl'), 'utf8').trim().split('\n')
  assert.equal(rows.length, n)
  return rows.map(line => schema.parse(JSON.parse(line)))
}
const answers = flag ? [] : read('reader', result, 2 * tasks.length)
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)
const mean = (a: number[]) => sum(a) / a.length
const percentile = (a: number[], p: number) => a.toSorted((x, y) => x - y)[Math.ceil(p * a.length) - 1]
const scores = engines.map(engine => {
  const records = read(engine, ranking, tasks.length)
  const replies = answers.filter(r => r.engine === engine)
  if (!flag) assert.equal(replies.length, tasks.length)
  const rows = tasks.map((task, i) => {
    const record = records[i]!
    assert.equal(record.id, task.id)
    assert.equal(record.engine, engine)
    const reply = replies[i]
    if (reply) {
      assert.equal(reply.id, task.id)
      assert.equal(reply.requestSHA256, hash(JSON.stringify(readerInput(task, record.retrieved))))
    }
    return verifyHits(task, record.retrieved, text => encoding.encode(text, [], []).length)
  })
  const query = records.map(r => r.queryMs)
  console.log(JSON.stringify({
    engine, n: rows.length, indexed: sum(tasks.map(task => task.entries.length)),
    recall: 100 * mean(rows.map(r => r.recall)), complete: rows.filter(r => r.recall === 1).length,
    indexMs: sum(records.map(r => r.indexMs)), meanTokens: mean(rows.map(r => r.tokens)),
    p50ms: percentile(query, 0.5), p95ms: percentile(query, 0.95),
    reader: flag ? undefined : {
      correct: replies.filter(r => r.correct).length, requests: replies.length,
      meanTokens: mean(replies.map(r => r.answer.input + r.answer.output)),
      input: sum(replies.map(r => r.answer.input)), output: sum(replies.map(r => r.answer.output)),
      judgeTokens: sum(replies.map(r => r.judge.input + r.judge.output)),
    },
  }))
  return rows
})
const paired = scores[0]!.map((row, i) => Math.sign(row.recall - scores[1]![i]!.recall))
console.log('Recall wins, ties, losses', [1, 0, -1].map(v => paired.filter(d => d === v).length))
