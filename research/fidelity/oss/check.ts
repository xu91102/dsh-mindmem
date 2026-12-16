import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { choice, configure, execute, plan, setup, sources } from './cases.ts'
const input = realpathSync(process.argv[2]!)
for (const pair of sources.keys()) {
  const root = mkdtempSync(join(input, 'pilot-'))
  try {
    const dir = setup(root, pair, input)[1]!
    for (const task of plan(pair).filter(task => task.round === 1)) {
      configure(dir, task)
      const run = (file: string) => execute(dir, join(input, 'py/bin/python'), task,
        choice.parse({ file, prefix: task.prefix }))
      assert(!run(task.files.find(f => f.file !== task.file)!.file).pass)
      const hit = run(task.file)
      assert(hit.pass)
      console.log(pair, task.test, hit.tests)
    }
  } finally { rmSync(root, { recursive: true, force: true }) }
}
