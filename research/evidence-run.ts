/** Fixed-width evidence retrieval. Only the MindMem arm makes a paid model call per question. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import { getEncoding } from 'js-tiktoken'
import { histories, type Original } from './evidence-data.ts'
import { openGateway, type Cost } from './live-gateway.ts'
import { refine, widen } from '../src/evidence.ts'
import { compactQuery, localVectors, prepareSemantic, queryViews } from '../src/semantic.ts'

const [file, split, arm, portText, directory] = process.argv.slice(2)
assert(file && split && directory && (arm === 'mindmem' || arm === 'mem0'))
const data = histories(file, split)
const port = Number(portText)
assert(Number.isInteger(port) && port > 0 && port <= 65535)
const base = join(resolve(directory), split + '-' + arm)
const dest = base + '.jsonl'
const saved = new Set<string>()
if (existsSync(dest)) for (const line of readFileSync(dest, 'utf8').trim().split('\n')) {
  const r = JSON.parse(line)
  assert(r.arm === arm && r.split === split && !saved.has(r.id))
  saved.add(r.id)
}
const encoding = getEncoding('o200k_base')
const count = (items: Original[]) => items.reduce((n, r) => n + encoding.encode(r.quote, [], []).length, 0)
const ids = (items: Original[]) => items.map(r => r.id)
type Peer = { prepare(entries: Original[], port: number): Promise<(q: string, k: number) => Promise<Original[]>> }
const peer: Peer | undefined = arm === 'mem0' ? await import(new URL('./mem0/locomo.ts', import.meta.url).href) : undefined
const embed = (texts: string[]) => localVectors(port, texts, AbortSignal.timeout(240000))
if (!peer) assert(process.env.MINDMEM_HOLDOUT_LIVE === 'yes')
const gateway = peer ? undefined : openGateway(base + '.sqlite')
try {
  for (const { entries, tasks } of data) {
    const pending = tasks.filter(r => !saved.has(r.id))
    if (!pending.length) continue
    const search = await peer?.prepare(entries, port)
    const rank = search ? undefined : prepareSemantic(entries, await embed(entries.map(e => e.quote)), undefined, true)
    for (let start = 0; start < pending.length; start += 3) {
      const batch = await Promise.allSettled(pending.slice(start, start + 3).map(async ({ id, question }) => {
        let selected: Original[]
        let audit
        if (search) selected = await search(question, 20)
        else {
          assert(rank && gateway)
          const query = compactQuery(await embed(queryViews(question, entries)))
          const pool = widen(rank(question, query, 20), rank(question, query, entries.length), 112)
          let cost: Cost | undefined
          let requestSHA256: string | undefined
          let promoted: unknown
          selected = await refine(question, pool, 20, 262144, async (system, text) => {
            const messages = [{ role: 'system', content: system }, { role: 'user', content: text }] as const
            const response = await gateway.send(id, 'select', [...messages], 512)
            cost = response.cost
            requestSHA256 = createHash('sha256').update(JSON.stringify(messages)).digest('hex')
            promoted = z.strictObject({ ids: z.array(z.int()).max(pool.length) }).parse(JSON.parse(response.content))
            return promoted
          }).catch(error => {
            if (!cost) throw error
            return pool.slice(0, 20)
          })
          audit = { candidates: ids(pool), poolTokens: count(pool), requestSHA256, cost, promoted }
        }
        assert.equal(selected.length, 20)
        assert.equal(new Set(ids(selected)).size, 20)
        appendFileSync(dest, JSON.stringify({ id, arm, split, retrieved: ids(selected), tokens: count(selected), audit }) + '\n',
          { mode: 0o600 })
      }))
      for (const result of batch) if (result.status === 'rejected') throw result.reason
    }
  }
} finally { gateway?.close() }
