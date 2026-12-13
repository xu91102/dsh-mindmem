/** Recompute synthetic scenario metrics from append-only observations. No network access. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { panel, pilot, score, stages, variants } from './scenarios.ts'

const dir = process.argv[2] ?? fileURLToPath(new URL('./v3/', import.meta.url))
const observation = z.strictObject({
  host: z.enum(['dsh', 'claude', 'codex', 'cursor']), id: z.string(), variant: z.enum(variants),
  answer: z.string().min(1), selector: z.string(), selected: z.string(), injected: z.string(),
  elapsed: z.int().nonnegative(), sharedControl: z.string().optional(),
  costs: z.array(z.strictObject({
    stage: z.enum(['select', 'answer']), input: z.int().positive(), output: z.int().positive(),
    ms: z.int().nonnegative(), model: z.literal('workbuddy/deepseek-v4.1-flash'),
  })),
})

const annotation = z.strictObject({
  cost: z.strictObject({
    stage: z.literal('judge'), input: z.int().positive(), output: z.int().positive(),
    ms: z.int().nonnegative(), model: z.literal('workbuddy/deepseek-v4.1-flash'),
  }).optional(),
  source: z.string(), case: z.string(), answerSHA256: z.string().length(64),
  decision: z.enum(['apply', 'withhold', 'misuse', 'mention']), note: z.string().min(1),
})
const notes = new Map<string, z.infer<typeof annotation>>()
const applications = join(dir, 'application.jsonl')
const audited = !process.argv[2] || existsSync(applications)
if (audited) for (const line of readFileSync(applications, 'utf8').trim().split('\n')) {
  const entry = annotation.parse(JSON.parse(line))
  assert(!notes.has(entry.source))
  notes.set(entry.source, entry)
}

function read(file: string) {
  const seen = new Set<string>()
  return readFileSync(join(dir, file + '.jsonl'), 'utf8').trim().split('\n').map((line, index) => {
    const out = observation.parse(JSON.parse(line))
    const row = [pilot, ...panel].find(item => item.id === out.id)
    assert(row)
    const key = [out.host, out.id, out.variant].join('/')
    assert(!seen.has(key), 'Duplicate result ' + key)
    seen.add(key)
    const calls = out.costs.length
    if (out.sharedControl) {
      assert.equal(out.variant, 'disabled')
      assert.equal(calls, 0)
    } else {
      assert.equal(out.costs.at(-1)?.stage, 'answer')
      assert.equal(calls, out.selector ? 2 : 1)
      if (out.selector) assert.equal(out.costs[0]?.stage, 'select')
    }
    if (out.variant === 'disabled') assert(!out.injected && !out.selector)
    const raw = score(row, out)
    const evidence = raw.positive ? stages(row, out) : undefined
    const source = file + '#' + (index + 1)
    const review = notes.get(source)
    if (audited && row !== pilot && (raw.positive || raw.wrong)) {
      assert(review, 'Missing assessment for ' + source)
      assert.equal(review.case, key)
      assert.equal(review.answerSHA256, createHash('sha256').update(out.answer).digest('hex'))
      assert.equal(raw.positive, ['apply', 'withhold'].includes(review.decision))
      notes.delete(source)
    }
    return { key, out, chain: Boolean(row.bridge), ...raw, evidence, decision: review?.decision }
  })
}
type Row = ReturnType<typeof read>[number]
const original = read('observations')
const archive = !process.argv[2] || existsSync(join(dir, 'retest.jsonl')) || existsSync(join(dir, 'repair.jsonl'))
const reruns = archive ? [...read('retest'), ...read('repair')] : []
const dsh = original.filter(r => r.out.host === 'dsh' && r.out.id !== pilot.id)
const rerunKeys = panel.map(p => 'dsh/' + p.id + '/temporary').concat(['dsh/handoff/corrected', 'dsh/release/cross'])
if (archive) assert.deepEqual(reruns.map(r => r.key).sort(), rerunKeys.sort())
const combined = dsh.map(r => reruns.find(other => other.key === r.key) ?? r)
const percentile = (times: number[], p: number) => times.sort((a, b) => a - b)[Math.ceil(times.length * p) - 1]
const sum = (a: number[]) => a.reduce((s, n) => s + n, 0)
function costs(rows: Row[]) {
  const calls = rows.flatMap(r => r.out.costs)
  const times = rows.map(r => r.out.elapsed)
  return { n: rows.length, requests: calls.length,
    input: sum(calls.map(c => c.input)), output: sum(calls.map(c => c.output)),
    p50ms: percentile(times, 0.5), p95ms: percentile(times, 0.95) }
}
function summarize(label: string, rows: Row[], count: number) {
  for (const variant of variants) assert.equal(rows.filter(r => r.out.variant === variant).length, count)
  const positives = rows.filter(r => r.positive)
  const correct = (t: Row[]) => t.filter(r => r.applied).length
  const errors = rows.filter(r => r.wrong || (r.positive && !r.applied) || r.stale || r.cross || r.forgotten)
  console.log(label, JSON.stringify({
    positive: correct(positives), n: positives.length, target: positives.filter(r => r.target).length,
    normal: correct(rows.filter(r => r.out.variant === 'normal')), disabled: correct(rows.filter(r => r.out.variant === 'disabled')),
    corrected: correct(rows.filter(r => r.out.variant === 'corrected')), stale: rows.filter(r => r.stale).length,
    candidate: positives.some(r => r.evidence?.candidate != null) ? positives.filter(r => r.evidence?.candidate).length : null,
    proposed: positives.some(r => r.evidence?.proposed != null) ? positives.filter(r => r.evidence?.proposed).length : null,
    injected: positives.filter(r => r.evidence?.injected).length,
    appliedAfterReview: audited ? positives.filter(r => r.decision === 'apply').length : null,
    misusedAfterReview: audited ? rows.filter(r => r.decision === 'misuse').length : null,
    wrong: rows.filter(r => r.wrong).length, negatives: count * 4, cross: rows.filter(r => r.cross).length,
    targetMention: rows.filter(r => r.wrong && r.used).length,
    forgotten: rows.filter(r => r.forgotten).length, overrides: rows.filter(r => r.overridden).length,
    misses: errors.map(r => r.key),
  }))
  for (const chain of [false, true]) {
    const group = positives.filter(r => r.chain === chain)
    console.log(chain ? '  linked' : '  single', JSON.stringify({ correct: correct(group), ...costs(group) }))
  }
}
summarize('DSH original', dsh, panel.length)
if (archive) summarize('DSH with 18 retests', combined, panel.length)
for (const host of ['claude', 'codex', 'cursor']) {
  const rows = original.filter(r => r.out.host === host)
  if (!archive && !rows.length) continue
  for (const { out } of rows) if (out.sharedControl) {
    assert.equal(out.sharedControl, 'claude/' + out.id + '/disabled')
    assert.equal(out.answer, original.find(r => r.key === out.sharedControl)?.out.answer)
  }
  summarize(host, rows, 3)
  console.log('  paid cases', JSON.stringify(costs(rows.filter(r => !r.out.sharedControl))))
}
if (archive) console.log('All initial calls and retests', JSON.stringify(costs([...original, ...reruns])))
for (const group of archive ? [dsh, combined] : [dsh]) {
  console.log('temporary', JSON.stringify(costs(group.filter(r => r.out.variant === 'temporary'))))
}

const peer = read('mem0')
assert.equal(notes.size, 0, 'Unmatched assessments')
assert.equal(peer.length, dsh.length)
assert(peer.every(r => r.out.costs.length === 1 && r.out.costs[0]?.stage === 'answer' && !r.out.sharedControl))
summarize('Mem0 OSS', peer, panel.length)
for (const [name, group] of Object.entries(archive ? { dsh, combined, peer } : { dsh, peer })) {
  console.log(name, JSON.stringify(costs(group)))
  const positive = group.filter(r => r.positive)
  const negative = group.filter(r => !r.positive && r.out.variant !== 'disabled')
  const pairs = (rows: Row[]) => {
    let wins = 0, losses = 0
    for (const row of rows) {
      const other = peer.find(r => r.key === row.key)
      assert(other && other.positive === row.positive)
      const ok = (r: Row) => r.positive ? r.applied : !r.wrong
      wins += Number(ok(row) && !ok(other))
      losses += Number(!ok(row) && ok(other))
    }
    return { wins, losses, ties: rows.length - wins - losses }
  }
  if (group !== peer) console.log('paired vs OSS', JSON.stringify({ positive: pairs(positive), negative: pairs(negative) }))
}
