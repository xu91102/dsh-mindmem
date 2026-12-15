/** Cache each generation once, outside the repository. A retry reuses all completed batches. */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import { openGateway } from './live-gateway.ts'
import { requests, panel, shardCount } from './auto.ts'

const [root, mode] = process.argv.slice(2)
assert(root && (mode === 'ordinary' || mode === 'direct') && process.argv.length === 4)
assert(process.env.MINDMEM_AUTO_LIVE === 'yes')
const base = resolve(root)
const seed = readFileSync(join(base, 'seed-auto'), 'utf8').trim()
const { seeds } = JSON.parse(readFileSync(new URL('./summary.json', import.meta.url), 'utf8'))
assert.match(seed, /^[a-f0-9]{32}$/u)
assert.equal(seed, seeds[mode])
const save = (file: string, value: unknown) => writeFileSync(file, JSON.stringify(value) + '\n', { flag: 'wx', mode: 0o600 })
const gateway = openGateway(join(base, 'generation.sqlite'), 115)
try {
  const tools = new Set<string>()
  for (let shard = 0; shard < shardCount; ++shard) {
    const dir = join(base, 'auto-' + shard)
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const batches = requests(shard, mode)
    async function generate(i: number) {
      const { prompt } = batches[i]!
      const file = join(dir, 'batch-' + i + '.json')
      if (!existsSync(file)) {
        const result = await gateway.send(shard + '/' + i, 'select', [{ role: 'user', content: prompt }], 5000)
        save(file, result)
      }
      const response = z.object({ content: z.string() }).parse(JSON.parse(readFileSync(file, 'utf8')))
      return z.object({ messages: z.array(z.string()) }).parse(JSON.parse(response.content)).messages
    }
    const drafts: string[][] = []
    const width = 3
    for (let i = 0; i < batches.length; i += width) {
      const group = await Promise.allSettled(batches.slice(i, i + width).map((_, offset) => generate(i + offset)))
      for (const row of group) {
        if (row.status === 'rejected') throw row.reason
        drafts.push(row.value)
      }
    }
    for (const [, id] of panel(seed, shard, drafts)) {
      assert(!tools.has(id))
      tools.add(id)
    }
    const path = join(dir, 'panel.json')
    if (!existsSync(path)) save(path, { seed, shard, drafts })
    else assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { seed, shard, drafts })
  }
  assert.equal(tools.size, 300)
} finally { gateway.close() }
