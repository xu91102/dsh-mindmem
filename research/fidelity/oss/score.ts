/** Verify the offline attempt ledgers, transcripts, action space and outcome of every paired job. */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { model } from '../../v38/live-gateway.ts'
import { args, arms, choice, cohort, configure, digest, execute, plan, setup, sources, type Job } from './cases.ts'
import { grade, signTest } from './stats.ts'

const root = process.argv[2]
const replay = root === '--verify'
const reference = replay ? undefined : process.argv[3]
assert(root && (!reference || cohort === 'validation'))
type Arm = typeof arms[number]
const hash = z.string().regex(/^[a-f0-9]{64}$/u)
const number = z.int().nonnegative()
const line = z.strictObject({
  input: hash, history: hash, related: z.boolean(), feedback: z.boolean(),
  calls: z.array(z.strictObject({ command: z.string(), pass: z.boolean(), tests: number })).min(1).max(2),
})
const totals = z.strictObject({
  arm: z.enum(arms), pair: number, tokens: number, cached: number, calls: number,
  counters: z.strictObject({ actor: number, selector: number, consolidation: number, reflection: number }),
})
const get = (file: string) => readFileSync(file, 'utf8').trim()
const detail = z.strictObject({
  actions: z.string(), tokens: number.positive(), cached: number, requests: number.positive(),
  related: number.max(18), feedback: number.max(18), tests: number,
})
const published = replay ? z.object({
  results: z.record(z.enum(arms), z.object({ details: z.array(detail).length(sources.length) })),
  cohort: z.literal(cohort), model: z.literal(model), histories: z.array(hash).length(sources.length),
  recheck: z.boolean(), versions: z.record(z.string(), hash),
}).parse(JSON.parse(get(process.argv[3]!))) : undefined
const jobs = sources.map((_, i) => plan(i))
const hashes = new Map<number, string>()
const counts = new Map<string, number>()
const alphabet = choice.shape.file.options.flatMap(file => choice.shape.prefix.options.map(prefix => ({ file, prefix })))
function answer(job: Job) {
  const id = alphabet.findIndex(x => x.file === job.file && x.prefix === job.prefix)
  assert(id >= 0)
  return id.toString(16)
}

function auditRow(row: z.infer<typeof line>, job: Job) {
  assert.equal(row.input, digest(job.text))
  const commands = alphabet.map(pick => 'pytest ' + args(job, pick).join(' '))
  const actions = row.calls.map(call => {
    if (call.command === 'invalid response') {
      assert(!call.pass && !call.tests)
      return 'x'
    }
    const id = commands.indexOf(call.command)
    assert(id !== -1 && call.tests > 0)
    assert.equal(call.pass, id.toString(16) === answer(job))
    const key = job.source.repo + '/' + job.test
    assert.equal(call.tests, counts.get(key) ?? call.tests)
    counts.set(key, call.tests)
    return id.toString(16)
  }).join('')
  grade([actions], answer(job))
  return actions
}

function ledger(path: string, meta: z.infer<typeof totals>) {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    const records = db.prepare('SELECT id, experiment, cost FROM attempts ORDER BY id').all()
    assert.equal(records.length, meta.calls)
    let tokens = 0, cached = 0
    for (const [i, record] of records.entries()) {
      assert(record.id === i + 1 && record.experiment === String(i + 1) && typeof record.cost === 'string')
      const cost = z.object({ model: z.literal(model), input: number.positive(), output: number.positive(),
        cachedInput: number.optional() }).parse(JSON.parse(record.cost))
      tokens += cost.input + cost.output
      cached += cost.cachedInput ?? 0
    }
    assert(tokens === meta.tokens && cached === meta.cached)
  } finally { db.close() }
}

function audit(arm: Arm, pair: number) {
  const mem0 = arm === 'default' || arm === 'coding'
  const path = join((mem0 && reference) || root!, arm + '-' + pair)
  const meta = totals.parse(JSON.parse(get(join(path, 'done.json'))))
  assert(meta.arm === arm && meta.pair === pair)
  ledger(join(path, 'calls.sqlite'), meta)
  const schedule = jobs[pair]!
  const rows = get(join(path, 'rows.jsonl')).split('\n').map(text => line.parse(JSON.parse(text)))
  assert.equal(rows.length, schedule.length)
  const codes = rows.map((row, i) => auditRow(row, schedule[i]!))
  const history = digest(rows.slice(0, 3).map(r => r.history).join(''))
  assert.equal(hashes.get(pair) ?? history, history)
  hashes.set(pair, history)
  assert(rows.slice(0, 3).every(r => r.calls.length === 2 && r.calls[1]!.pass))
  if (arm === 'noFeedback' || mem0) assert(rows.every(row => !row.feedback))
  if (arm === 'noLinks' || mem0) assert(rows.every(row => !row.related))
  const trials = rows.slice(3)
  const actor = trials.reduce((n, row) => n + row.calls.length, 0)
  assert.equal(meta.counters.actor, actor)
  if (mem0) assert.equal(meta.calls, actor + schedule.length)
  else assert(meta.calls >= Object.values(meta.counters).reduce((sum, k) => sum + k, 0))
  return { actions: codes.slice(3).join(' '), tokens: meta.tokens, cached: meta.cached, requests: meta.calls,
    related: trials.filter(r => r.related).length, feedback: trials.filter(r => r.feedback).length,
    tests: trials.flatMap(r => r.calls).reduce((a, v) => a + v.tests, 0) }
}

const expected = jobs.map(schedule => schedule.slice(3).map(answer).join(''))
const phases = ['transfer', 'migration', 'repeat']
function score(arm: Arm) {
  const details = published?.results[arm].details ?? sources.map((_, pair) => audit(arm, pair))
  const codes = details.flatMap(row => row.actions.split(' '))
  const sum = (key: 'tokens' | 'cached' | 'requests' | 'related' | 'feedback' | 'tests') =>
    details.reduce((n, row) => n + row[key], 0)
  const schedule = jobs.flatMap(items => items.slice(3))
  return {
    ...grade(codes, expected.join('')),
    phases: Object.fromEntries(phases.map(name => {
      const selected = (_: unknown, i: number) => schedule[i]!.phase === name
      return [name, grade(codes.filter(selected), schedule.filter(selected).map(answer).join(''))]
    })),
    byProject: details.map((row, i) => grade(row.actions.split(' '), expected[i]!).passed),
    tokens: sum('tokens'), cached: sum('cached'), requests: sum('requests'), related: sum('related'),
    feedback: sum('feedback'), tests: sum('tests'), details,
  }
}
const results = Object.fromEntries(arms.map(arm => [arm, score(arm)])) as Record<Arm, ReturnType<typeof score>>
const main = results.pr10
const contrasts = arms.slice(1).map(arm => {
  const other = results[arm]
  const test = signTest(main.byProject.map((n, i) => n - other.byProject[i]!))
  const qualifies = main.passed > other.passed && test.wins > test.losses && test.p < 0.025
    && phases.every(phase => main.phases[phase]!.passed >= other.phases[phase]!.passed)
  return [arm, { ...test, qualifies }] as const
})
const paired = Object.fromEntries(contrasts)
const manifest = (path: string) => Object.fromEntries(get(join(path, 'versions')).split('\n')
  .map(line => line.split('  ')).map(([sha, name]) => [name, hash.parse(sha)]))
// Replay only validated public action codes. Never pass commands from result files to a shell.
function replayTests(directory: string, pair: number) {
  assert(Number.isInteger(pair) && pair >= 0 && pair < sources.length)
  const root = realpathSync(directory)
  const dir = mkdtempSync(join(root, 'verify-'))
  try {
    const cwd = setup(dir, pair, root)[1]!
    const checked = new Map<string, number>()
    for (const arm of arms) {
      const record = results[arm].details[pair]!
      let tests = 0
      for (const [i, turns] of record.actions.split(' ').entries()) {
        const task = jobs[pair]![i + 3]!
        for (const digit of turns) {
          if (digit === 'x') continue
          const key = task.text + digit
          if (!checked.has(key)) {
            configure(cwd, task)
            const result = execute(cwd, join(root, 'py/bin/python'), task, alphabet[parseInt(digit, 16)]!)
            assert.equal(result.pass, digit === answer(task))
            checked.set(key, result.tests)
          }
          tests += checked.get(key)!
        }
      }
      assert.equal(tests, record.tests)
    }
    console.log(sources[pair]!.repo, checked.size, 'distinct pytest jobs replayed')
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

if (published) {
  // Check the complete public aggregation, never treat it as proof of the underlying private calls.
  const original = JSON.parse(get(process.argv[3]!))
  assert.deepEqual(original.expected, expected)
  assert.deepEqual(original.results, results)
  assert.deepEqual(original.paired, paired)
  assert.equal(original.meetsCriterion, paired.default!.qualifies && paired.coding!.qualifies)
  if (process.argv[4]) replayTests(process.argv[4], Number(process.argv[5]))
  console.log(cohort, published.recheck ? 'recheck' : 'primary', main.tasks * arms.length, 'task scores verified')
} else {
  const versions = manifest(root)
  if (reference) {
    const prior = manifest(reference)
    for (const file of new Set([...Object.keys(prior), ...Object.keys(versions)])) {
      if (file !== 'src/post-turn.ts') assert.equal(versions[file], prior[file])
    }
  }
  assert.equal(counts.size, 36)
  console.log(JSON.stringify({ cohort, recheck: Boolean(reference), model, versions, expected,
    histories: [...hashes.values()], results, paired, meetsCriterion: paired.default!.qualifies && paired.coding!.qualifies }, null, 2))
}
