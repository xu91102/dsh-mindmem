/** Offline checks over the paid request ledger and private extraction rows. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { model, type Cost } from './live-gateway.ts'
import { loadAuto, shardCount } from './auto.ts'

const cost = z.strictObject({
  stage: z.literal('select'), model: z.literal(model), ms: z.int().nonnegative(),
  input: z.int().positive(), output: z.int().positive(), cachedInput: z.int().nonnegative().optional(),
})

export const round = (x: number) => Number(x.toFixed(2))
const sum = (xs: number[]) => xs.reduce((s, n) => s + n, 0)
const mean = (xs: number[]) => round(sum(xs) / xs.length)
const tokens = (c: Cost) => c.input + c.output
const json = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as unknown

/** Reconcile every counted response with one and only one successful local gateway attempt. */
export function ledger(path: string) {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    const rows = db.prepare('SELECT experiment, stage, cost FROM attempts').all()
    const completed = new Map<string, Cost>()
    for (const row of rows) {
      if (row.cost === null) continue
      assert(typeof row.experiment === 'string' && typeof row.cost === 'string' && !completed.has(row.experiment))
      const value = cost.parse(JSON.parse(row.cost))
      assert.equal(row.stage, value.stage)
      completed.set(row.experiment, value)
    }
    const failed = rows.length - completed.size
    return {
      check(key: string, value: Cost) {
        assert.deepEqual(value, completed.get(key))
        completed.delete(key)
      },
      finish() { assert.equal(completed.size, 0); return failed },
    }
  } finally { db.close() }
}

const observation = z.strictObject({
  arm: z.enum(['team', 'mem0', 'mem0-fair']), group: z.enum(['constant', 'implicit', 'temporary']), id: z.string(),
  inputSHA256: z.hash('sha256'), records: z.int().nonnegative(), scoped: z.boolean(), matched: z.boolean(),
  costs: z.array(cost).max(1),
})
export function extraction(root: string, originals: Set<string>, comparator: 'mem0' | 'mem0-fair' = 'mem0') {
  const generation = ledger(join(root, 'generation.sqlite'))
  const generated: number[] = []
  const seen = new Set<string>()
  const rows: z.infer<typeof observation>[] = []
  let failed = 0
  const seed = readFileSync(join(root, 'seed-auto'), 'utf8').trim()
  for (let shard = 0; shard < shardCount; ++shard) {
    const dir = join(root, 'auto-' + shard)
    const panel = loadAuto(dir)
    const input = z.object({ seed: z.literal(seed), shard: z.literal(shard), drafts: z.array(z.array(z.string())).length(6) })
      .parse(json(join(dir, 'panel.json')))
    for (const [i, draft] of input.drafts.entries()) {
      const row = z.object({ cost, content: z.string() }).parse(json(join(dir, 'batch-' + i + '.json')))
      for (const message of draft) {
        assert(!originals.has(message.trim()), 'Repeated draft within or across panels')
        originals.add(message.trim())
      }
      generation.check(shard + '/' + i, row.cost)
      generated.push(tokens(row.cost))
      assert.deepEqual(JSON.parse(row.content).messages, draft)
    }
    for (const [, id] of panel) { assert(!seen.has(id)); seen.add(id) }
    for (const arm of ['team', comparator] as const) {
      const audit = ledger(join(dir, 'auto-' + arm + '.sqlite'))
      const lines = readFileSync(join(dir, 'auto-' + arm + '.jsonl'), 'utf8').trim().split('\n')
      assert.equal(lines.length, panel.length)
      for (const [i, [group, id, text]] of panel.entries()) {
        const row = observation.parse(JSON.parse(lines[i]!))
        assert(row.group === group && row.arm === arm && row.id === id && row.inputSHA256 === createHash('sha256').update(text).digest('hex'))
        assert(!row.scoped || row.matched)
        assert(!row.matched || row.records > 0)
        assert(row.costs.length || (!row.records && arm === 'team'))
        for (const c of row.costs) audit.check(id, c)
        rows.push(row)
      }
      failed += audit.finish()
    }
  }
  assert.equal(seen.size, 300)
  const report = (arm: 'team' | typeof comparator) => {
    const values = rows.filter(r => r.arm === arm)
    const hits = (group: string) => values.filter(r => r.group === group && r.scoped).length
    const constant = hits('constant')
    const implicit = hits('implicit')
    const temporaryWrites = values.filter(r => r.group === 'temporary' && r.records > 0).length
    const usage = values.map(r => sum(r.costs.map(tokens)))
    return { constant, implicit, durable: constant + implicit,
      durableHitRate: (constant + implicit) / 200,
      temporaryWrites,
      temporarySkipRate: (100 - temporaryWrites) / 100,
      correct: constant + implicit + 100 - temporaryWrites,
      durableMissesBeforeCall: values.filter(r => r.group !== 'temporary' && !r.scoped && !r.costs.length).length,
      durableMissesAfterCall: values.filter(r => r.group !== 'temporary' && !r.scoped && r.costs.length).length,
      calls: sum(values.map(r => r.costs.length)), meanDS: mean(usage),
      totalDS: sum(usage),
      cacheReportedCalls: sum(values.map(r => r.costs.filter(c => c.cachedInput !== undefined).length)),
      cachedTokens: sum(values.map(r => sum(r.costs.map(c => c.cachedInput ?? 0)))) }
  }
  return { total: seen.size, perGroup: 100, mindmem: report('team'), mem0: report(comparator), incompleteAttempts: failed,
    authoring: { calls: generated.length, tokens: sum(generated), incompleteAttempts: generation.finish() } }
}
