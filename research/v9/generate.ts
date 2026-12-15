/** Cache each generation once, outside the repository. A retry reuses all completed batches. */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import { openGateway } from '../live-gateway.ts'
import { confirmation, sectors as followup, semantic, studyReport } from '../v13/requests.ts'
import { v14 } from '../v14/requests.ts'
import { v15 } from '../v15/requests.ts'
import { v16 } from '../v16/requests.ts'
import { v17 } from '../v17/requests.ts'
import { v18 } from '../v18/requests.ts'
import { v19 } from '../v19/requests.ts'
import { v20 } from '../v20/requests.ts'
import { v21 } from '../v21/requests.ts'
import { v22 } from '../v22/requests.ts'
import { v23 } from '../v23/requests.ts'
import { v24 } from '../v24/requests.ts'
import { v25 } from '../v25/requests.ts'
import { v26 } from '../v26/requests.ts'
import { v27 } from '../v27/requests.ts'
import { v28 } from '../v28/requests.ts'
import { v29 } from '../v29/requests.ts'
import { v30 } from '../v30/requests.ts'
import { v31 } from '../v31/requests.ts'
import { v32 } from '../v32/requests.ts'
import { v33 } from '../v33/requests.ts'
import { v34 } from '../v34/requests.ts'
import { v35 } from '../v35/requests.ts'
import { v38 } from '../v38/requests.ts'
import { assertStudySeeds } from './io.ts'
import { requests, panel, shardCount } from './auto.ts'

const [root, seed, study = 'v9', mode] = process.argv.slice(2)
const pairedDomains = new Map([
  ['intent', { ordinary: confirmation, direct: followup }],
  ['semantic', semantic], ['v14', v14], ['v15', v15], ['v16', v16], ['v17', v17], ['v18', v18], ['v19', v19], ['v20', v20], ['v21', v21], ['v22', v22], ['v23', v23], ['v24', v24], ['v25', v25], ['v26', v26], ['v27', v27], ['v28', v28], ['v29', v29], ['v30', v30], ['v31', v31], ['v32', v32], ['v33', v33], ['v34', v34], ['v35', v35], ['v38', v38],
]).get(study)
const paired = pairedDomains !== undefined
const sectors = study === 'v10' ? [
  'furniture showrooms, product demonstrations and retail service',
  'dance academies, public technique demonstrations and class scheduling',
  'rail freight, cargo terminals and dispatch operations',
  'architecture studios, planning permission and drawings',
  'sports broadcasting, program editing and rights management',
] : study === 'v11' ? [
  'cross-platform mobile engineering, build pipelines and app store release checks',
  'on-call engineering, incident response and service recovery reviews',
  'science centers, live educational demonstrations and group visits',
  'book publishing, translation permissions, reproduction rights and editorial approval',
  'grocery distribution, warehouse inventory and dispatch coordination',
] : study === 'v12' ? [
  'software library teams, compatibility checks, release packaging and code review',
  'research computing, dataset imports, quality checks and processing pipelines',
  'vocational schools, instructor demonstrations, lab equipment and practice workshops',
  'documentary production, image permissions, distribution licenses and footage reviews',
  'public transit depots, vehicle maintenance, shift changes and inspection reports',
] : study === 'v13' ? [
  'web application teams, internationalization, browser compatibility and release coordination',
  'data warehouse teams, data catalog maintenance, import jobs and reliability reporting',
  'public libraries, circulation workflows, collection transfers and event bookings',
  'professional education, course authors, instructor scheduling and peer evaluation',
  'packaging design, typography, production proofs, supplier liaison and order fulfillment',
] : pairedDomains?.[mode === 'ordinary' ? 'ordinary' : 'direct'] ?? []
assert(root && seed && /^[a-f0-9]{32}$/u.test(seed) && process.env.MINDMEM_AUTO_LIVE === 'yes')
const base = resolve(root)
if (paired) {
  const expected = JSON.parse(readFileSync(studyReport(study), 'utf8'))
  assert(mode === 'ordinary' || mode === 'direct')
  assert.equal(seed, expected.seeds[mode])
} else {
  assert(study === 'v9' || study === 'v10' || study === 'v11' || study === 'v12' || study === 'v13')
  assertStudySeeds(study, readFileSync(join(base, 'seed'), 'utf8').trim(), seed)
}
const save = (file: string, value: unknown) => writeFileSync(file, JSON.stringify(value) + '\n', { flag: 'wx', mode: 0o600 })
const gateway = openGateway(join(base, 'generation.sqlite'), 115)
try {
  const tools = new Set<string>()
  for (let shard = 0; shard < shardCount; ++shard) {
    const dir = join(base, 'auto-' + shard)
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const batches = requests(shard, sectors[shard], paired && mode === 'direct')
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
    const width: number = study === 'v11' || study === 'v12' || study === 'v13' || paired ? 3 : 2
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
