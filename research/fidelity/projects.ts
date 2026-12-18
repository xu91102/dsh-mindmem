/** Isolated executable fixtures. The model selects an index, never a command to evaluate. */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const components = ['billing', 'warehouse', 'checkout', 'orders', 'dispatch', 'catalog',
  'reporting', 'inventory', 'returns', 'pricing', 'forecast', 'rewards']
const profiles = [
  ['Asia/Tokyo', 'America/Chicago', 'Europe/Paris', 'Australia/Sydney'],
  ['eager', 'compact', 'normalized', 'archived'],
  ['office', 'branch', 'retail', 'web'],
  ['utf8', 'latin1', 'utf-16le', 'utf-16be'],
]
export type ProjectTask = ReturnType<typeof casesFor>[number]

/** Reproducible project constraints, independent of arm and launch order. */
export function casesFor(seed: string) {
  return components.map((module, index) => {
    const bytes = createHash('sha256').update(seed + '/' + module).digest()
    const before = bytes[0]! % 4
    const after = index === 2 || index === 5 ? (before + 1 + bytes[1]! % 3) % 4 : before
    const family = index % 4
    const values = profiles[family]!
    const commands = values.map(value => [
      'TZ=' + value + ' node --test ' + module + '/calendar.test.mjs',
      'node ' + module + '/report.mjs ' + value + '.db',
      'esbuild ' + module + '/entry.ts --bundle --platform=node --alias:config=./' + module + '/' + value + '.ts',
      'node ' + module + '/decode.mjs ' + value,
    ][family]!)
    const goal = ['run the local-date regression tests', 'query the SQLite revenue summary',
      'bundle the TypeScript worker with the correct configuration', 'decode the incoming product feed'][family]!
    return { module, family, commands, before, after, values, goal, explicit: index >= 10 }
  })
}

function sample(c: ProjectTask, next: boolean) {
  return next ? 'second-' + c.module : 'initial-' + c.module
}

/** Install real, disposable files. Change the input between practice and evaluation. */
export function prepare(root: string, c: ProjectTask, next: boolean) {
  const dir = join(root, c.module)
  mkdirSync(dir, { recursive: true })
  const input = sample(c, next)
  const selected = next ? c.after : c.before
  const value = c.values[selected]!
  if (c.family === 0) {
    writeFileSync(join(dir, 'date'), next ? '2025-02-20T03:00Z' : '2025-01-01T03:00Z')
    writeFileSync(join(dir, 'calendar.test.mjs'), `
      import {readFileSync} from 'node:fs'
      import test from 'node:test'
      const date = new Date(readFileSync(new URL('date', import.meta.url),'utf8'))
      test('local hour', () => {
        const expected = Number(new Intl.DateTimeFormat('en-GB',{timeZone:${JSON.stringify(value)},hour:'2-digit',hourCycle:'h23'}).format(date))
        if (date.getHours() !== expected) throw Error('calendar offset mismatch')
      })
    `)
  } else if (c.family === 1) {
    for (const name of c.values) {
      const db = new DatabaseSync(join(dir, name + '.db'))
      try {
        db.exec('DROP TABLE IF EXISTS sales')
        if (name === value) {
          db.exec('CREATE TABLE sales(amount INTEGER)')
          db.prepare('INSERT INTO sales VALUES (?),(?)').run(24, next ? 42 : 7)
        }
      } finally { db.close() }
    }
    writeFileSync(join(dir, 'report.mjs'), `
      import {DatabaseSync} from 'node:sqlite'
      import {fileURLToPath} from 'node:url'
      const db = new DatabaseSync(fileURLToPath(new URL(process.argv[2],import.meta.url)),{readOnly:true})
      console.log(db.prepare('SELECT sum(amount) AS total FROM sales').get().total)
      db.close()
    `)
  } else if (c.family === 2) {
    writeFileSync(join(dir, 'entry.ts'), "import {profile} from 'config'; console.log(profile)")
    for (const name of c.values) writeFileSync(join(dir, name + '.ts'),
      name === value ? 'export const profile: string = ' + JSON.stringify(input) : 'export const legacy = true')
  } else {
    const bytes = Buffer.from(input + '-café', value.startsWith('utf-16') ? 'utf16le' : value as BufferEncoding)
    writeFileSync(join(dir, 'feed.bin'), value === 'utf-16be' ? bytes.swap16() : bytes)
    writeFileSync(join(dir, 'decode.mjs'), `
      import {readFileSync} from 'node:fs'
      console.log(new TextDecoder(process.argv[2]).decode(readFileSync(new URL('feed.bin',import.meta.url))))
    `)
  }
}

/** Use allowlisted argv and verify the process result and product independently of the model. */
export function execute(root: string, c: ProjectTask, pick: number, next: boolean) {
  assert(Number.isInteger(pick) && pick >= 0 && pick < c.commands.length)
  const words = c.commands[pick]!.split(' ')
  const env: NodeJS.ProcessEnv = { NODE_NO_WARNINGS: '1' }
  if (c.family === 0) env.TZ = words.shift()!.slice(3)
  let bin = process.execPath
  if (words.shift() === 'esbuild') {
    const cli = fileURLToPath(import.meta.resolve('esbuild/bin/esbuild'))
    // Windows keeps the package's Node launcher. npm's .cmd shim requires a shell.
    if (process.platform === 'win32') words.unshift(cli)
    else bin = cli
    env.PATH = join(process.execPath, '..')
  }
  const r = spawnSync(bin, words, { env, cwd: root, encoding: 'utf8', timeout: 10000, maxBuffer: 65536 })
  if (r.error) throw r.error
  assert(r.status !== null)
  const product = r.stdout.trim()
  const pass = r.status === 0 && [
    /pass 1/u.test(product), product === (next ? '66' : '31'),
    product.includes(JSON.stringify(sample(c, next))), product === sample(c, next) + '-café',
  ][c.family]!
  return { pass, output: pass ? 'exit 0, output verified' : 'validation failed: ' +
    ['calendar offset mismatch', 'missing sales table', 'missing profile export', 'incorrect decoded text'][c.family] }
}
