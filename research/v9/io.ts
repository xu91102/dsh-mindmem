/** Validate private ranking and gateway logs against the exact case inputs. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { model, type Message } from '../live-gateway.ts'
import type { Study } from './study.ts'
import { sha, type History } from './tasks.ts'

export const arms = ['mindmem', 'mem0'] as const
const indices = z.array(z.int().nonnegative()).max(20)
const rank = z.strictObject({ selected: indices, fixed: indices, structured: z.boolean().optional(), queryMs: z.number().nonnegative() })
const result = z.strictObject({ indexMs: z.number().nonnegative(), ranks: z.array(rank) })

export function loadRank(root: string, i: number, history: History, study: Study = 'v9') {
  const file = join(root, 'ranks', i + '.json')
  const row = z.strictObject({ hash: z.string(), mindmem: result, mem0: result }).parse(JSON.parse(readFileSync(file, 'utf8')))
  assert.equal(row.hash, sha(JSON.stringify(history)))
  for (const arm of arms) {
    assert.equal(row[arm].ranks.length, history.questions.length)
    for (const { selected, fixed, structured } of row[arm].ranks) {
      assert.equal(structured !== undefined, study !== 'v9' && arm === 'mindmem')
      for (const ids of [fixed, selected]) {
        assert.equal(new Set(ids).size, ids.length)
        assert(ids.every(index => index < history.entries.length))
      }
      if (arm === 'mem0') assert.deepEqual(selected, fixed)
    }
  }
  return row
}

export const cost = z.strictObject({
  stage: z.enum(['select', 'answer', 'judge']), model: z.literal(model), ms: z.int().nonnegative(),
  input: z.int().positive(), output: z.int().positive(),
})
const response = z.strictObject({ request: z.hash('sha256'), content: z.string().min(1), cost })
export const verdict = z.strictObject({ correct: z.boolean() })

export function checked(path: string, stage: 'answer' | 'judge', messages: Message[]) {
  const row = response.parse(JSON.parse(readFileSync(path, 'utf8')))
  assert.equal(row.request, sha(JSON.stringify(messages)))
  assert.equal(row.cost.stage, stage)
  return row
}

/** Bind both private directories to the published study, before opening their ledgers. */
export function assertStudySeeds(study: Study, seed: string, extractionSeed: string) {
  const path = new URL('../' + study + '/summary.json', import.meta.url)
  const expected = JSON.parse(readFileSync(path, 'utf8'))
  assert.equal(seed, expected.seed, 'Unexpected question seed for ' + study)
  assert.equal(extractionSeed, expected.extractionSeed, 'Unexpected extraction seed for ' + study)
}
