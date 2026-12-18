/** Recompute the paired counts and input fingerprint without publishing messages. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { shardCount } from './auto.ts'

interface Observation {
  id: string
  group: string
  inputSHA256: string
  scoped: boolean
  records: number
}

/** Compare two observations already validated by the extraction scorer. */
export function outcome(a: Observation, b: Observation) {
  assert(a.id === b.id && a.group === b.group && a.inputSHA256 === b.inputSHA256)
  const correct = (row: Observation) => row.group === 'temporary' ? row.records === 0 : row.scoped
  if (correct(a)) return correct(b) ? 'both' : 'mindmemOnly'
  return correct(b) ? 'mem0Only' : 'neither'
}

if (import.meta.main) {
  const root = process.argv[2]
  assert(root && process.argv.length === 3, 'Usage: node benchmarks/v38/paired.ts RUN')
  // Validate the seeds, both arms, original inputs and usage ledgers first.
  const scorer = fileURLToPath(new URL('./score-intent.ts', import.meta.url))
  execFileSync(process.execPath, [scorer, root], { stdio: ['ignore', 'ignore', 'inherit'] })
  const empty = () => ({ both: 0, mindmemOnly: 0, mem0Only: 0, neither: 0 })
  const counts = { ordinary: empty(), direct: empty(), durable: empty(), temporary: empty(), overall: empty() }
  const hashes = new Set<string>()
  for (const mode of ['ordinary', 'direct'] as const) {
    for (let i = 0; i < shardCount; ++i) {
      const dir = join(root, mode, 'auto-' + i)
      const read = (arm: string): Observation[] => readFileSync(join(dir, 'auto-' + arm + '.jsonl'), 'utf8')
        .trim().split('\n').map(line => JSON.parse(line))
      const team = read('team')
      const mem0 = read(process.env.MEM0_FAIR_INSTRUCTIONS === 'yes' ? 'mem0-fair' : 'mem0')
      assert.equal(team.length, mem0.length)
      for (const [index, row] of team.entries()) {
        const key = outcome(row, mem0[index]!)
        hashes.add(row.inputSHA256)
        if (row.group === 'temporary') counts.temporary[key]++
        else {
          counts[mode][key]++
          counts.durable[key]++
        }
        counts.overall[key]++
      }
    }
  }
  assert.equal(hashes.size, 600)
  const inputHash = createHash('sha256').update([...hashes].join('\n') + '\n').digest('hex')
  console.log(JSON.stringify({ inputHash, ...counts }, null, 2))
}
