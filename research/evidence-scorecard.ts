/** Offline pairing, validation and scoring of all V6 observations. Never calls the gateway. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getEncoding } from 'js-tiktoken'
import { z } from 'zod'
import { refine } from '../src/evidence.ts'
import { panels } from './automatic.ts'
import { readerInput } from './blind-input.ts'
import { histories } from './evidence-data.ts'
import { holdout, verifyHits } from './holdout.ts'
import { model } from './live-gateway.ts'

const [locomo, long, dir = 'research/v6', flag] = process.argv.slice(2)
assert(locomo && long && (!flag || flag === '--pairs'))
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex')
const sum = (rows: number[]) => rows.reduce((a, b) => a + b, 0)
const mean = (rows: number[]) => Number((sum(rows) / rows.length).toFixed(2))
const ms = z.int().nonnegative()
const cost = z.strictObject({ model: z.literal(model), ms, input: z.int().positive(), output: z.int().positive() })
const tokens = (row: z.infer<typeof cost>) => row.input + row.output
const select = cost.extend({ stage: z.literal('select') })
const digest = z.hash('sha256')
const audit = z.strictObject({
  candidates: z.array(z.string()).min(21).max(112), poolTokens: z.int().positive(),
  requestSHA256: digest, cost: select, promoted: z.strictObject({ ids: z.array(z.int()).max(112) }).optional(),
})
const hits = z.object({ id: z.string(), retrieved: z.array(z.string()).length(20) })
const engine = z.enum(['mindmem', 'mem0'])
const answer = z.strictObject({
  engine, id: z.string(), requestSHA256: digest, answerSHA256: digest, correct: z.boolean(),
  answer: cost.extend({ stage: z.literal('answer') }), judge: cost.extend({ stage: z.literal('judge') }),
})

function read<T>(name: string, schema: z.ZodType<T>, size: number, base = dir) {
  const lines = readFileSync(join(base, name + '.jsonl'), 'utf8').trim().split('\n')
  assert.equal(lines.length, size, name)
  return lines.map(line => schema.parse(JSON.parse(line)))
}

const encoding = getEncoding('o200k_base')
const lengths = new Map<string, number>()
function count(s: string) {
  const cached = lengths.get(s)
  if (cached !== undefined) return cached
  const length = encoding.encode(s, [], []).length
  lengths.set(s, length)
  return length
}
const splitSize = { locomo: 193, previous: 48, blind: 73 }

const csv = ['split,question,labels,compact_hits,first_hits,repeat_hits,oss_hits,first_tokens,oss_tokens,first_selector_ds_tokens']

async function compare(split: keyof typeof splitSize) {
  const size = splitSize[split]
  const data = histories(split === 'locomo' ? locomo! : long!, split)
  const cases = data.flatMap(({ entries, tasks }) => {
    const positions = new Map(entries.map(e => [e.id, e]))
    assert.equal(positions.size, entries.length)
    return tasks.map(task => ({ ...task, entries, positions }))
  })
  assert.equal(cases.length, size)
  assert.equal(new Set(cases.map(r => r.id)).size, size)
  const ranking = hits.extend({ arm: engine, split: z.literal(split), tokens: z.int().positive() }).strict()
  const oss = split === 'blind' ? read('blind-mem0', ranking.extend({ arm: z.literal('mem0') }), size)
    : split === 'locomo' ? read('oss-old', hits, size, 'research/v5')
      : read('mem0', hits.extend({ engine: z.literal('mem0') }), size, 'research/v5')
  const source = ranking.extend({ arm: z.literal('mindmem'), audit })
  const first = read(split + '-mindmem', source, size)
  const repeat = read('repeat/' + split + '-mindmem', source, size)
  const find = <T extends { id: string }>(rows: T[], id: string) => {
    const row = rows.find(x => x.id === id)
    assert(row, 'Missing observation ' + id)
    return row
  }
  type Score = ReturnType<typeof verifyHits>
  type Reviewed = Score & { ds: number; poolTokens: number; ms: number }
  const pairs: { baseline: Score; compact: Score; first: Reviewed; repeat: Reviewed }[] = []
  for (const task of cases) {
    const { id, entries, positions, question } = task
    const peer = find(oss, id)
    const baseline = verifyHits(task, peer.retrieved, count)
    if ('tokens' in peer) assert.equal(peer.tokens, baseline.tokens)
    const primary = find(first, id)
    async function verify(row: typeof primary) {
      const { candidates, poolTokens, requestSHA256, promoted, cost } = row.audit
      assert.deepEqual(candidates, primary.audit.candidates)
      assert.equal(candidates.length, Math.min(112, entries.length))
      assert.equal(new Set(candidates).size, candidates.length)
      const pool = candidates.map(k => {
        const item = positions.get(k)
        assert(item)
        return item
      })
      assert.equal(sum(pool.map(r => count(r.quote))), poolTokens)
      let request = ''
      const result = await refine(question, pool, 20, 262144, async (system, text) => {
        request = hash([{ role: 'system', content: system }, { role: 'user', content: text }])
        return promoted
      }).catch(error => {
        if (!(error instanceof z.ZodError)) throw error
        return pool.slice(0, 20)
      })
      assert.equal(request, requestSHA256)
      assert.deepEqual(result.map(r => r.id), row.retrieved)
      const score = verifyHits(task, row.retrieved, count)
      assert.equal(score.tokens, row.tokens)
      return { ...score, ds: tokens(cost), poolTokens, ms: cost.ms }
    }
    const pair = { baseline, compact: verifyHits(task, primary.audit.candidates.slice(0, 20), count),
      first: await verify(primary), repeat: await verify(find(repeat, id)) }
    pairs.push(pair)
    assert.match(id, /^[a-zA-Z0-9_-]+$/u)
    const n = task.expected.length
    csv.push([split, id, n, ...[pair.compact, pair.first, pair.repeat, baseline].map(r => Math.round(n * r.recall)),
      pair.first.tokens, baseline.tokens, pair.first.ds].join(','))
  }
  const results = Object.fromEntries((['baseline', 'compact', 'first', 'repeat'] as const).map(mode => {
    const rows = pairs.map(p => p[mode])
    const wins = pairs.filter(r => r[mode].recall > r.baseline.recall).length
    const losses = pairs.filter(r => r[mode].recall < r.baseline.recall).length
    return [mode, {
      recall: mean(rows.map(r => r.recall * 100)), complete: rows.filter(r => r.recall === 1).length,
      tokens: mean(rows.map(r => r.tokens)), wins, losses, ties: size - wins - losses,
      ...((mode === 'first' || mode === 'repeat') && {
        poolTokens: mean(pairs.map(r => r[mode].poolTokens)), selector: mean(pairs.map(r => r[mode].ds)),
        selectorMs: mean(pairs.map(r => r[mode].ms)),
      }),
    }]
  }))
  return { size, ...results }
}

function reading() {
  const tasks = holdout(long!, 'blind')
  const results = read('reader', answer, tasks.length * 2)
  const seen = new Set<string>()
  return Object.fromEntries(engine.options.map(arm => {
    const rankings = read('blind-' + arm, hits, tasks.length)
    const rows = results.filter(r => r.engine === arm)
    assert.equal(rows.length, tasks.length)
    for (const r of rows) {
      const task = tasks.find(t => t.id === r.id)
      const row = rankings.find(t => t.id === r.id)
      assert(row && task && !seen.has(arm + '/' + r.id))
      seen.add(arm + '/' + r.id)
      assert.equal(hash(readerInput(task, row.retrieved)), r.requestSHA256)
    }
    return [arm, { correct: rows.filter(r => r.correct).length, reader: mean(rows.map(r => tokens(r.answer))),
      grading: mean(rows.map(r => tokens(r.judge))) }]
  }))
}

function automatic(panel: keyof typeof panels) {
  const turns = panels[panel]
  return Object.fromEntries(['mindmem', 'statements', 'mem0'].map(arm => {
    const rows = read((panel === 'fresh' ? 'fresh/' : '') + 'auto-' + arm, z.strictObject({
      arm: z.literal(arm), id: z.string(), group: z.string(), matched: z.boolean(), records: z.int().nonnegative(),
      costs: z.array(select).min(arm === 'mem0' ? 1 : 0).max(1),
    }), turns.length)
    for (const [i, [group, id]] of turns.entries()) {
      const r = rows[i]!
      assert(r.id === id && r.group === group && (!r.matched || r.records > 0))
    }
    const matches = (name: string) => rows.filter(r => r.group === name && r.matched).length
    return [arm, { constant: matches('constant'), implicit: matches('implicit'), temporary: matches('temporary'),
      temporaryWrites: rows.filter(r => r.group === 'temporary' && r.records > 0).length,
      calls: rows.flatMap(r => r.costs).length, ds: mean(rows.map(r => sum(r.costs.map(tokens)))) }]
  }))
}

const summary = {
  locomo: await compare('locomo'), previous: await compare('previous'), blind: await compare('blind'),
  reading: reading(), automatic: { development: automatic('development'), fresh: automatic('fresh') },
}
console.log(flag ? csv.join('\n') : JSON.stringify(summary, null, 2))
