/** Replay local edits from private logs or check the public paired transfer counts. */
import { transferStatuses } from '../../../../plugins/mindmem/transfer.ts'
import { repeatedFailure } from '../observed/repeated.ts'
import { Replay } from '../replay.ts'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { witnessStudy, observedStudy, conditionStudy, auditProposal, arms, callStudy, contrastStudy, digest, edit, evaluation, evaluate, inspect, projects, schedule, source } from '../jobs.ts'
import { grade } from '../stats.ts'
import { model } from '../../../v38/live-gateway.ts'

const root = process.argv[2]!
assert(root && callStudy)
const get = (file: string) => readFileSync(file, 'utf8').trim()
const hash = z.string().regex(/^[0-9a-f]{64}$/u)
const attempt = z.strictObject({ edit: hash.nullable(), proposed: hash.nullable().optional(), verdict: evaluation.shape.verdict })
const row = z.strictObject({
  transferStatus: z.enum([...transferStatuses, 'unavailable']).optional(),
  arm: z.enum(arms), trial: z.int().min(0).max(2), project: z.string(), id: z.string(), input: hash,
  interrupted: z.int().nonnegative(), chars: z.int().min(0).max(8000), attempts: z.array(attempt).min(1).max(2),
})
type Row = z.infer<typeof row>
const planned = [0, 1, 2].flatMap(trial => projects.flatMap(project =>
  arms.flatMap(arm => schedule(project, trial).filter(j => j.phase === 'initial').map((job, i) =>
    ({ arm, trial, project, id: job.id, job, i })))))

// Partial results require the frozen outage inventory. The normal scorer still requires every job.
function interimInventory() {
  if (!process.argv.slice(root === '--verify' ? 4 : 3).includes('--interim')) return
  assert(witnessStudy)
  const raw = readFileSync(new URL('../witness/checkpoint.json', import.meta.url), 'utf8')
  const inventory = z.object({
    planned: z.literal(planned.length), completed: z.record(z.string(), hash),
    http429: z.record(z.string(), z.object({ ledger: hash })), unstarted: z.array(z.string()),
  }).parse(JSON.parse(raw))
  const names = [...Object.keys(inventory.completed), ...Object.keys(inventory.http429), ...inventory.unstarted]
  assert.deepEqual(names.sort(), planned.map(nameOf).sort())
  assert(Object.keys(inventory.completed).length > 0 && Object.keys(inventory.completed).length < planned.length)
  return { ...inventory, digest: digest(raw) }
}
function nameOf(r: Pick<Row, 'arm' | 'project' | 'trial'>) {
  return [r.arm, r.project, r.trial].join('-')
}
const interim = interimInventory()
const scheduleAll = interim ? planned.filter(r => Object.hasOwn(interim.completed, nameOf(r))) : planned

function replay() {
  if (interim) {
    const completed = readdirSync(root).filter(name => existsSync(join(root, name, 'done.json')))
    assert.deepEqual(completed.sort(), Object.keys(interim.completed).sort())
    for (const name of completed) {
      assert.equal(digest(readFileSync(join(root, name, 'rows.jsonl'), 'utf8')), interim.completed[name])
    }
  }
  const folder = dirname(root)
  const interrupted = new Map<string, number>()
  for (const directory of readdirSync(folder).filter(x => x.startsWith('interruption-'))) {
    const path = join(folder, directory)
    for (const name of readdirSync(path).filter(x => existsSync(join(path, x, 'calls.sqlite')))) {
      const file = join(path, name, 'rows.jsonl')
      const kept = existsSync(file) ? get(file).split('\n') : []
      const current = get(join(root, name, 'rows.jsonl')).split('\n')
      assert.deepEqual(kept, current.slice(0, kept.length))
      assert(kept.length < current.length)
      const key = name + '/' + kept.length
      interrupted.set(key, (interrupted.get(key) ?? 0) + 1)
    }
  }
  const inputs = new Replay<ReturnType<typeof inspect>>(contrastStudy ? 256 : 1)
  const outcomes = new Replay<ReturnType<typeof evaluate>>(contrastStudy ? 256 : 1)
  const rows = scheduleAll.map(({ job, i, ...key }) => {
    const name = nameOf(key)
    const dir = join(root, name)
    assert(existsSync(join(dir, 'done.json')))
    const raw = get(join(dir, 'rows.jsonl')).split('\n')
    assert.equal(raw.length, schedule(job.project, key.trial).filter(j => j.phase === 'initial').length)
    const r = JSON.parse(raw[i]!)
    const { context } = source(folder, job)
    assert.equal(r.phase, 'initial')
    assert.equal(r.id, job.id)
    assert.equal(r.input, digest(JSON.stringify([job.text, context])))
    assert.equal(r.recall, digest(r.probe.memory))
    assert.equal(r.chars, r.probe.memory.length)
    const baseline = inputs.match(job.id, r.investigation.initial, () => inspect(folder, job), x => x.initial)
    assert.equal(r.investigation.expansions.length, r.attempts.length)
    assert.equal(r.proposals?.length, conditionStudy ? r.attempts.length : undefined)
    const repeated = observedStudy && process.argv[3] === '--audit-repeated-failures'
      ? repeatedFailure(r.attempts, () => evaluate(folder, job, edit.parse(r.attempts[0].patch))) : undefined
    if (repeated) console.error('Repeated failure audit', name, JSON.stringify(repeated))
    const attempts = r.attempts.map((a: Record<string, unknown>, n: number) => {
      const { ids, digest: expected, assessment } = r.investigation.expansions[n]
      const excerpts = baseline.inquiry.expand({ read: ids })
      assert.equal(ids.length, excerpts.length)
      assert.equal(digest(JSON.stringify(excerpts)), expected)
      if (assessment) assert.deepEqual(baseline.inquiry.assess({ read: ids, assessment }, r.probe.memory, context), assessment)
      const patch = edit.nullable().parse(a.patch)
      const id = patch && digest(JSON.stringify(patch))
      const k = job.id + '/' + id
      if (!repeated) outcomes.match(k, { verdict: a.verdict, ...(a.fault ? { fault: a.fault } : {}) }, () => evaluate(folder, job, patch))
      return { edit: id, ...auditProposal(context, r.proposals?.[n], patch), verdict: a.verdict }
    })
    const token = name + '/' + i
    let count = interrupted.get(token) ?? 0
    if (conditionStudy) {
      const ledger = new DatabaseSync(join(dir, 'calls.sqlite'), { readOnly: true })
      try {
        const records = ledger.prepare('SELECT cost FROM attempts ORDER BY id').all()
        const operations = records.length - r.attempts.length * 2
        const meta = JSON.parse(get(join(dir, 'done.json')))
        assert.equal(meta.calls, records.length)
        assert.equal(operations, key.arm === 'previous' ? 0 : key.arm === 'mindmem' ? meta.counters.selector : 1)
        assert(operations === 1 || (operations === 0 && !r.chars))
        const unavailable = records.filter(item => {
          assert(typeof item.cost === 'string')
          return JSON.parse(item.cost).unavailable
        }).length
        assert.equal(r.unavailable, unavailable)
        if (r.probe.transferStatus) {
          const first = records[0]?.cost
          const unavailableSelection = operations === 1 && typeof first === 'string' && !!JSON.parse(first).unavailable
          assert.equal(r.probe.transferStatus === 'unavailable', unavailableSelection)
        }
        count += unavailable
      } finally { ledger.close() }
    }
    interrupted.delete(token)
    return row.parse({ ...key, input: r.input, chars: r.chars, interrupted: count, attempts,
      ...(r.probe.transferStatus === undefined ? {} : { transferStatus: r.probe.transferStatus }) })
  })
  assert.equal(interrupted.size, 0)
  return rows
}

function summarize(rows: Row[]) {
  const report = (group: Row[]) => {
    const stats = grade(group.map(r => r.attempts.map(a => a.verdict === 'passed' ? 'p' : 'f').join('')))
    return { ...stats, rescued: stats.passed - stats.first, hints: group.filter(r => r.chars > 0).length,
      interrupted: group.filter(r => r.interrupted > 0).length, interruptions: group.reduce((n, r) => n + r.interrupted, 0) }
  }
  return Object.fromEntries(arms.map(arm => {
    const group = rows.filter(r => r.arm === arm)
    return [arm, { total: report(group), trials: [0, 1, 2].map(t => report(group.filter(r => r.trial === t))) }]
  }))
}

const check = root === '--verify' ? JSON.parse(get(process.argv[3]!)) : undefined
const records = z.array(row).length(scheduleAll.length).parse(check ? check.records : replay())
const id = (r: Row) => [r.project, r.id, r.trial].join('/')
const inputs = new Map<string, string>()
const exclude = new Set<string>()
// Earlier reports contain no selection status. Do not infer a model decision from a missing hint.
const audited = observedStudy || records.some(r => r.transferStatus !== undefined)
for (const [index, r] of records.entries()) {
  assert.equal(r.transferStatus !== undefined, audited && r.arm === 'mindmem')
  if (r.transferStatus) {
    assert.equal(r.chars > 0, r.transferStatus === 'probe' || r.transferStatus === 'contrast')
    if (r.transferStatus === 'unavailable') assert(r.interrupted > 0)
  }
  const expected = scheduleAll[index]!
  for (const key of ['arm', 'trial', 'project', 'id'] as const) assert.equal(r[key], expected[key])
  for (const a of r.attempts) {
    assert.equal(a.proposed !== undefined, conditionStudy)
    if (conditionStudy) assert.equal(a.proposed === null, a.edit === null)
  }
  if (r.arm === 'previous' || (!conditionStudy && r.interrupted)) assert.equal(r.chars, 0)
  if (r.interrupted) exclude.add(id(r))
  if (inputs.has(id(r))) assert.equal(r.input, inputs.get(id(r)))
  inputs.set(id(r), r.input)
}
const counts = new Map<string, number>()
for (const r of records) {
  grade([r.attempts.map(a => a.verdict === 'passed' ? 'p' : 'f').join('')])
  counts.set(id(r), (counts.get(id(r)) ?? 0) + 1)
}
const paired = records.filter(r => counts.get(id(r)) === arms.length)
if (!interim) assert.equal(paired.length, planned.length)
const result = { model, ...(interim ? { interim: {
    checkpoint: interim.digest, planned: planned.length, completed: records.length, paired: paired.length,
    interruptedBeforeCompletion: Object.keys(interim.http429).length, unstarted: interim.unstarted.length,
  } } : {}), results: summarize(paired), uninterrupted: summarize(paired.filter(r => !exclude.has(id(r)))),
  ...(contrastStudy ? {} : { withoutSqlitedict: summarize(records.filter(r => r.project !== 'sqlitedict')) }), records }
if (check) {
  assert.deepEqual(result, check)
  console.log('Verified', records.length, 'transfer records,', paired.length, 'in complete pairs')
} else console.log(JSON.stringify(result, null, 2))
