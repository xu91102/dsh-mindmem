/** Verify private ledgers and replay local edits, or recompute public verdicts and paired statistics. */
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { model } from '../../v38/live-gateway.ts'
import { arms, manifest, patches, recovery, digest, edit, execute, projects, schedule, source } from './jobs.ts'
import { compare, containsReplacement, grade, checkInterruptedActor, recoveryStats } from './stats.ts'

const root = process.argv[2]
assert(root)
const isPublic = root === '--verify'
const get = (path: string) => readFileSync(path, 'utf8').trim()
const number = z.int().nonnegative()
const hash = z.string().regex(/^[0-9a-f]{64}$/u)
const row = z.strictObject({
  probe: z.strictObject({ memory: z.string().max(8000), stored: z.string() }).optional(),
  id: z.string(), phase: z.enum(['initial', 'backport', 'repeat']), input: hash, chars: number.max(8000),
  checked: z.boolean(), adapt: z.boolean(), recall: hash,
  attempts: z.array(z.strictObject({ patch: edit.nullable(), verdict: z.string() })).min(1).max(2),
})
const totals = z.strictObject({
  nonStopCall: number.positive().optional(), shared: number.max(2).optional(), arm: z.enum(arms), project: z.string(), trial: number.max(2), tokens: number, cached: number,
  calls: number.max(300), counters: z.strictObject({
    actor: number, selector: number, preflight: number, reflection: number, consolidation: number,
  }),
})
type Arm = typeof arms[number]
const detail = z.strictObject({
  ...totals.shape, rows: z.array(z.strictObject({
    failedText: z.boolean().optional(), saved: z.boolean().optional(), visible: z.boolean().optional(),
    id: row.shape.id, phase: row.shape.phase, input: hash, chars: row.shape.chars, checked: z.boolean(), adapt: z.boolean(),
    attempts: z.array(z.strictObject({ edit: hash.nullable(), verdict: z.enum([
      'passed', 'invalid edit', 'regression failed', 'syntax error', 'unsupported import', 'unsupported call',
    ]) })).min(1).max(2),
  })),
})
type Detail = z.infer<typeof detail>
const verified = new Map<string, string>()
const inputs = new Map<string, string>()
function readLedger(path: string) {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    return db.prepare('SELECT id, experiment, cost FROM attempts ORDER BY id').all().map((record, i) => {
      assert(record.id === i + 1 && record.experiment === String(i + 1))
      return record.cost
    })
  } finally { db.close() }
}

function ledger(folder: string, meta: z.infer<typeof totals>) {
  const records = readLedger(join(folder, 'calls.sqlite'))
  if (meta.nonStopCall !== undefined) {
    assert(recovery && records.length === meta.nonStopCall && records.at(-1) === null)
    const log = get(folder + '.log')
    assert(log.includes('at async choose ('))
    const issues = JSON.parse(log.split('ZodError: ')[1]!.split('\n    at ')[0]!)
    z.tuple([z.object({
      code: z.literal('invalid_value'), values: z.tuple([z.literal('stop')]),
      path: z.tuple([z.literal('choices'), z.literal(0), z.literal('finish_reason')]),
    })]).parse(issues)
    records.push(...readLedger(join(folder, 'continuation.sqlite')))
  }
  assert.equal(records.length, meta.calls)
  let tokens = 0, cached = 0
  for (const [i, value] of records.entries()) {
    if (i + 1 === meta.nonStopCall) continue
    assert(typeof value === 'string')
    const cost = z.object({ model: z.literal(model), input: number.positive(), output: number.positive(),
      cachedInput: number.optional() }).parse(JSON.parse(value))
    tokens += cost.input + cost.output
    cached += cost.cachedInput ?? 0
  }
  assert(tokens === meta.tokens && cached === meta.cached)
}

function audit(arm: Arm, trial: number, project: string) {
  const folder = join(root!, [arm, project, trial].join('-'))
  const meta = totals.parse(JSON.parse(get(join(folder, 'done.json'))))
  ledger(folder, meta)
  const jobs = schedule(project, trial)
  const priorFailures = new Map<string, string>()
  const priorEdits = new Map<string, string>()
  const rows = get(join(folder, 'rows.jsonl')).split('\n').map((line, i) => {
    const { recall, attempts, probe, ...rest } = row.parse(JSON.parse(line))
    const job = jobs[i]!
    const context = source(dirname(root!), job).context
    assert.equal(rest.input, digest(JSON.stringify([job.text, context])))
    assert.equal(rest.chars === 0, recall === digest(''))
    assert.equal(!!probe, patches)
    const coverage: { failedText?: boolean; saved?: boolean; visible?: boolean } = {}
    if (probe) {
      assert.equal(digest(probe.memory), recall)
      assert.equal(probe.memory.length, rest.chars)
      const last = attempts.at(-1)!
      if (job.phase === 'initial' && last.verdict === 'passed') {
        priorEdits.set(job.id, last.patch!.replacement)
        coverage.saved = containsReplacement(probe.stored, last.patch!.replacement)
      } else if (recovery && job.phase === 'initial' && attempts[0]!.patch) {
        const attempted = attempts[0]!.patch.replacement
        priorFailures.set(job.id, attempted)
        coverage.failedText = containsReplacement(probe.stored, attempted)
      } else if (recovery && job.phase === 'repeat' && priorFailures.has(job.id)) {
        coverage.failedText = containsReplacement(probe.memory, priorFailures.get(job.id)!)
      } else if (priorEdits.has(job.id)) {
        coverage.visible = containsReplacement(probe.memory, priorEdits.get(job.id)!)
      }
    }
    return { ...rest, ...coverage, attempts: attempts.map(({ patch, verdict }) => {
      const edit = patch && digest(JSON.stringify(patch))
      const key = [job.id, job.version, edit].join('/')
      if (!verified.has(key)) verified.set(key, execute(dirname(root!), job, patch))
      assert.equal(verified.get(key), verdict)
      return { edit, verdict }
    }) }
  })
  return detail.parse({ ...meta, rows })
}

const code = (r: Detail['rows'][number]) => r.attempts.map(a => a.verdict === 'passed' ? 'p' : 'f').join('')
function validate(d: Detail, arm: Arm, trial: number, project: string) {
  assert(d.arm === arm && d.project === project && d.trial === trial)
  const jobs = schedule(project, trial)
  assert.equal(d.rows.length, jobs.length)
  assert.equal(d.rows[0]!.chars, 0)
  for (const [i, item] of d.rows.entries()) {
    const job = jobs[i]!
    assert(item.id === job.id && item.phase === job.phase)
    const key = job.id + '/' + job.version
    assert.equal(inputs.get(key) ?? item.input, item.input)
    inputs.set(key, item.input)
    if (patches) {
      const initial = d.rows.find(r => r.id === job.id && r.phase === 'initial')!
      const passed = code(initial).endsWith('p')
      assert.equal(item.saved !== undefined, job.phase === 'initial' && passed)
      assert.equal(item.visible !== undefined, job.phase !== 'initial' && passed)
      assert.equal(item.failedText !== undefined, recovery && job.phase !== 'backport' && !passed && !!initial.attempts[0]!.edit)
      if (item.visible || (job.phase === 'repeat' && item.failedText)) assert(item.chars > 0)
    }
    if (item.checked) assert((arm === 'mindmem' || (patches && arm === 'previous')) && item.chars > 0)
    if (item.adapt) assert(item.checked)
    for (const a of item.attempts) if (!a.edit) assert.equal(a.verdict, 'invalid edit')
  }
  const { actor, preflight } = d.counters
  if (d.nonStopCall !== undefined) {
    assert(recovery && !['default', 'coding'].includes(arm) && d.shared !== undefined && actor === d.calls + d.shared)
    checkInterruptedActor(d.rows.flatMap(r => r.attempts), d.shared, d.nonStopCall)
  }
  assert.equal(grade(d.rows.map(code)).attempts, actor)
  if (arm !== 'mindmem' && (!patches || arm !== 'previous')) assert.equal(preflight, 0)
  assert.equal(d.shared !== undefined, patches)
  const sdk = arm === 'default' || arm === 'coding'
  assert.equal(d.calls + (d.shared ?? 0), Object.values(d.counters).reduce((a, b) => a + b, 0) + (sdk ? jobs.length : 0))
}

function summarize(group: Detail[]) {
  const jobs = group.flatMap(d => d.rows)
  const phase = (name: string) => grade(jobs.filter(x => x.phase === name).map(code))
  const repeats = jobs.filter(x => x.phase === 'repeat')
  const eligible = repeats.filter(x => jobs.some(y => y.id === x.id && y.phase === 'initial' && code(y).endsWith('p')))
  const exact = eligible.filter(x => code(x) === 'p' && jobs.some(y =>
    y.id === x.id && y.phase === 'initial' && y.attempts.at(-1)!.edit === x.attempts[0]!.edit))
  const sum = (f: (d: Detail) => number) => group.reduce((a, b) => a + f(b), 0)
  return { ...grade(jobs.map(code)), initial: phase('initial'), backport: phase('backport'), repeat: phase('repeat').first,
    repeated: phase('repeat'), projects: group.map(d => grade(d.rows.map(code)).first),
    cold: grade(group.map(d => code(d.rows[0]!))), warm: grade(group.flatMap(d => d.rows.slice(1).map(code))),
    ...(recovery ? {
      ...recoveryStats(jobs),
      failedProbes: repeats.filter(r => r.failedText !== undefined).length,
      failedListed: jobs.filter(r => r.phase === 'initial' && r.failedText).length,
      failedVisible: repeats.filter(r => r.failedText).length,
    } : {}),
    ...(patches ? {
      saved: jobs.filter(x => x.saved).length, visible: eligible.filter(x => x.visible).length,
      visibleExact: exact.filter(x => x.visible).length, withMemory: repeats.filter(x => x.chars).length,
      transferEligible: jobs.filter(x => x.phase === 'backport' && x.visible !== undefined).length,
      transferVisible: jobs.filter(x => x.phase === 'backport' && x.visible).length,
      shared: sum(d => d.shared!),
    } : {}),
    eligible: eligible.length, exact: exact.length, withRecall: exact.filter(r => r.chars).length,
    repeatedSuccess: eligible.filter(r => code(r) === 'p').length,
    firstInvalid: jobs.filter(r => r.attempts[0]!.verdict === 'invalid edit').length,
    invalid: jobs.flatMap(r => r.attempts).filter(a => a.verdict === 'invalid edit').length,
    checked: jobs.filter(x => x.checked).length, adapt: jobs.filter(x => x.adapt).length,
    preflight: sum(d => d.counters.preflight), requests: sum(d => d.calls), tokens: sum(d => d.tokens), cached: sum(d => d.cached) }
}
const prior = isPublic ? JSON.parse(get(process.argv[3]!)) : undefined
const versions = prior ? z.record(z.string(), hash).parse(prior.versions) :
  Object.fromEntries(get(join(root, 'versions')).split('\n').map(l => l.split('  ')).map(([v, name]) => [name, hash.parse(v)]))
assert.equal(versions['research/fidelity/repair/' + manifest], digest(readFileSync(new URL(manifest, import.meta.url), 'utf8')))
const records: Detail[] = []
const results = Object.fromEntries(arms.map(arm => [arm, [0, 1, 2].map(trial => summarize(projects.map(project => {
  const d = prior ? detail.parse(prior.records[records.length]) : audit(arm, trial, project)
  validate(d, arm, trial, project)
  records.push(d)
  return d
})))])) as Record<Arm, ReturnType<typeof summarize>[]>
if (patches) {
  for (const project of projects) for (const trial of [0, 1, 2]) {
    const group = records.filter(d => d.project === project && d.trial === trial)
    assert.equal(group.filter(d => d.shared === 0).length, 1)
    for (const d of group) {
      const attempts = d.rows[0]!.attempts
      assert.deepEqual(attempts, group[0]!.rows[0]!.attempts)
      assert(d.shared === 0 || d.shared === attempts.length)
    }
  }
}
const contrasts = Object.fromEntries(arms.slice(1).map(arm => [arm, compare(results.mindmem, results[arm], projects.length)]))
const report = { model, versions, projects, results, contrasts, stable: contrasts.default!.stable && contrasts.coding!.stable, records }
if (prior) {
  assert.deepEqual(prior, report)
  console.log(records.length, 'trajectories verified')
} else {
  console.error(verified.size, 'distinct verdicts checked')
  // Keep one trajectory per line for inspection and deterministic diffs.
  const header = JSON.stringify({ model, versions, projects, results, contrasts, stable: report.stable }, null, 2)
  console.log(header.slice(0, -2) + ',\n  "records": [\n    ' + records.map(r => JSON.stringify(r)).join(',\n    ') + '\n  ]\n}')
}
