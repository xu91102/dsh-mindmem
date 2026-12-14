/** Score fresh ordinary messages separately from user-directed requests. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { model } from '../live-gateway.ts'
import { extraction } from '../v9/results.ts'

const [root, study = 'intent'] = process.argv.slice(2)
assert(root && (study === 'intent' || study === 'semantic'))
const { seeds } = JSON.parse(readFileSync(new URL(study + '-summary.json', import.meta.url), 'utf8'))
const seen = new Set<string>()
function check(mode: 'ordinary' | 'direct') {
  const dir = join(root!, mode)
  const seed = readFileSync(join(dir, 'seed-auto'), 'utf8').trim()
  assert.equal(seed, seeds[mode])
  for (let i = 0; i < 5; ++i) {
    const { drafts } = JSON.parse(readFileSync(join(dir, 'auto-' + i, 'panel.json'), 'utf8'))
    for (const text of drafts.flat()) {
      assert(!seen.has(text.trim()), 'Repeated draft across panels')
      seen.add(text.trim())
    }
  }
  return extraction(dir, true)
}
assert.notEqual(seeds.ordinary, seeds.direct)
console.log(JSON.stringify({ seeds, model, mem0: '3.3.1', ordinary: check('ordinary'), direct: check('direct') }, null, 2))
