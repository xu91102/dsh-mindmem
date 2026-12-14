/** Rebuild paired reports from source positions and sanitized WorkBuddy costs. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getEncoding } from 'js-tiktoken'
import { z } from 'zod'
import { linkedTasks } from './linked.ts'
import { scopedPanel } from './v8/panel.ts'
import { loadPanel } from './v7/panel.ts'
import { readerInput } from './blind-input.ts'
import { holdout, localTasks, verifyHits } from './holdout.ts'
import { model } from './live-gateway.ts'

const [long, dir = '', flag] = process.argv.slice(2)
assert(long && dir && !dir.startsWith('--') && (!flag || flag === '--pairs' || flag === '--v8'),
  'Usage: node research/local-scorecard.ts <long> <private-run-directory> [--pairs|--v8]')
const sha = (input: string) => createHash('sha256').update(input).digest('hex')
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
const mean = (values: number[]) => Number((sum(values) / values.length).toFixed(2))
const cost = z.strictObject({
  model: z.literal(model), ms: z.int().nonnegative(), input: z.int().positive(), output: z.int().positive(),
})
const tokens = (c: z.infer<typeof cost>) => c.input + c.output
const engine = z.enum(['mindmem', 'mem0'])
const results = z.strictObject({ engine, id: z.string(), retrieved: z.array(z.string()).length(20) })
const reading = z.strictObject({
  engine, id: z.string(), requestSHA256: z.hash('sha256'), answerSHA256: z.hash('sha256'), correct: z.boolean(),
  answer: cost.extend({ stage: z.literal('answer') }), judge: cost.extend({ stage: z.literal('judge') }),
})
const tokenizer = getEncoding('o200k_base')
const csv = ['panel,id,labels,mindmem_hits,mem0_hits,mindmem_quote_tokens,mem0_quote_tokens,mindmem_ds,mem0_ds,mindmem_correct,mem0_correct']

function load<T>(panel: string, file: string, schema: z.ZodType<T>, n: number) {
  const lines = readFileSync(join(dir, panel, file + '.jsonl'), 'utf8').trim().split('\n')
  assert.equal(lines.length, n)
  return lines.map(line => schema.parse(JSON.parse(line)))
}

function measurements(panel: 'temporal' | 'links' | 'updates', path: string) {
  const tasks = panel === 'links' ? linkedTasks() : panel === 'updates' ? holdout(path, panel) : localTasks(path, panel)
  const readers = load(panel, 'reader', reading, 2 * tasks.length)
  const ranks = engine.options.map(arm => load(panel, arm, results, tasks.length))
  const pairs = tasks.map((task, i) => {
    const [a, b] = engine.options.map((arm, j) => {
      const row = ranks[j]![i]!
      assert(row.engine === arm && row.id === task.id)
      const reader = readers.find(r => r.engine === arm && r.id === task.id)
      assert(reader && reader.requestSHA256 === sha(JSON.stringify(readerInput(task, row.retrieved))))
      const { tokens: quoteTokens, recall } = verifyHits(task, row.retrieved, s => tokenizer.encode(s, [], []).length)
      const hits = task.expected.filter(id => row.retrieved.includes(id)).length
      return { hits, recall, quoteTokens, correct: reader.correct, input: reader.answer.input, output: reader.answer.output,
        ds: tokens(reader.answer), judge: tokens(reader.judge) }
    })
    assert(a && b)
    csv.push([panel, task.id, task.expected.length, a.hits, b.hits, a.quoteTokens, b.quoteTokens, a.ds, b.ds,
      Number(a.correct), Number(b.correct)].join(','))
    return { labels: task.expected.length, mindmem: a, mem0: b }
  })
  return pairs
}

function aggregate(pairs: ReturnType<typeof measurements>) {
  function summarize(arm: z.infer<typeof engine>) {
    const rows = pairs.map(p => p[arm])
    return {
      meanRecallPct: mean(rows.map(r => 100 * r.recall)), hits: sum(rows.map(r => r.hits)),
      complete: rows.filter(r => r.recall === 1).length, meanQuoteTokens: mean(rows.map(r => r.quoteTokens)),
      correct: rows.filter(r => r.correct).length, meanSelectorDS: 0, meanAnswerInput: mean(rows.map(r => r.input)),
      meanAnswerOutput: mean(rows.map(r => r.output)), meanSelectAndAnswerDS: mean(rows.map(r => r.ds)),
      meanGradingDS: mean(rows.map(r => r.judge)),
    }
  }
  const usage = (arm: z.infer<typeof engine>) => sum(pairs.map(p => p[arm].ds))
  return {
    questions: pairs.length, labels: sum(pairs.map(p => p.labels)),
    mindmem: summarize('mindmem'), mem0: summarize('mem0'),
    reductionPct: Number((100 * (1 - usage('mindmem') / usage('mem0'))).toFixed(2)),
    cheaper: pairs.filter(p => p.mindmem.ds < p.mem0.ds).length,
    higherRecall: pairs.filter(p => p.mindmem.hits > p.mem0.hits).length,
    lowerRecall: pairs.filter(p => p.mindmem.hits < p.mem0.hits).length,
  }
}

/** Compare all prior multi-session tasks with the corresponding explicit-write OSS rankings in this run. */
function regression(panel: 'previous' | 'blind', path: string) {
  const tasks = holdout(path, panel)
  function score(arm: z.infer<typeof engine>) {
    const rows = load(panel, arm, results.extend({ engine: z.literal(arm) }), tasks.length)
    const stats = tasks.map((task, i) => {
      const row = rows[i]!
      assert.equal(row.id, task.id)
      return verifyHits(task, row.retrieved, text => tokenizer.encode(text, [], []).length)
    })
    return { meanRecallPct: mean(stats.map(r => 100 * r.recall)), complete: stats.filter(r => r.recall === 1).length,
      meanQuoteTokens: mean(stats.map(r => r.tokens)) }
  }
  return { questions: tasks.length, mindmem: score('mindmem'), mem0: score('mem0') }
}

function extraction(panel: 'v7' | 'v8', folder: string) {
  const cases = panel === 'v8' ? scopedPanel : loadPanel(join(dir, folder))
  assert.equal(new Set(cases.map(r => r[1])).size, cases.length)
  return Object.fromEntries(['team', 'mem0'].map(arm => {
    const rows = load(folder, 'auto-' + arm, z.strictObject({
      arm: z.literal(arm), group: z.string(), id: z.string(), matched: z.boolean(),
      inputSHA256: panel === 'v7' ? z.hash('sha256') : z.never().optional(),
      scoped: panel === 'v8' ? z.boolean() : z.never().optional(), records: z.int().nonnegative(),
      costs: z.array(cost.extend({ stage: z.literal('select') })).min(arm === 'mem0' ? 1 : 0).max(1),
    }), cases.length)
    for (const [i, [group, id, text]] of cases.entries()) {
      const r = rows[i]!
      assert(text.toLowerCase().includes(id) && r.group === group && r.id === id)
      if (panel === 'v7') assert.equal(r.inputSHA256, sha(text), 'V7 input mismatch for ' + arm + '/' + id)
      assert(!r.matched || r.records > 0)
      assert(!r.scoped || r.matched)
      if (panel === 'v8') {
        assert(text.includes(scopedPanel[i]![3]))
        assert(!r.records || r.costs.length)
      }
    }
    const matches = (group: string) => rows.filter(r => r.group === group && r.matched).length
    const details = panel === 'v8' ? {
      scoped: rows.filter(r => r.group !== 'temporary' && r.scoped).length,
      correct: rows.filter(r => r.group === 'temporary' ? !r.records : r.scoped).length,
    } : {}
    return [arm, { ...details, constant: matches('constant'), implicit: matches('implicit'), temporary: matches('temporary'),
      temporaryWrites: rows.filter(r => r.group === 'temporary' && r.records > 0).length,
      calls: rows.flatMap(r => r.costs).length, meanDS: mean(rows.map(r => sum(r.costs.map(tokens)))) }]
  }))
}

function latest(path: string) {
  const updates = measurements('updates', path)
  const links = measurements('links', path)
  assert.equal(updates.length, 70)
  assert.equal(links.length, 72)
  return {
    model, updates: aggregate(updates), links: aggregate(links), combined: aggregate([...updates, ...links]),
    automatic: extraction('v8', 'workflows'),
  }
}

const summary = flag === '--v8' ? latest(long) : {
  temporal: aggregate(measurements('temporal', long)),
  automatic: extraction('v7', 'auto'),
  previous: regression('previous', long), priorBlind: regression('blind', long),
}
console.log(flag === '--pairs' ? csv.join('\n') : JSON.stringify(summary, null, 2))
