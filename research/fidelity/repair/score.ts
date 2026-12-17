/** Verify private ledgers and replay local edits, or recompute public verdicts and paired statistics. */
import { checkCompletion, coldAttempts, Replay } from './replay.ts'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { z } from 'zod'
import { model } from '../../v38/live-gateway.ts'
import { assessmentSchema, diagnostic, reviewSchema } from '../../../src/investigation.ts'
import { reconsiderStudy, localStudy, revisionStudy, observedStudy, conditionStudy, auditProposal, contrastStudy, retentionStudy, arms, manifest, patches, recovery, contextStudy, trustStudy, pathStudy, coldControl, digest, edit, inspect, evaluate, projects, schedule, source } from './jobs.ts'
import { compare, containsReplacement, grade, checkInterruptedActor, recoveryStats, contextStats } from './stats.ts'

const root = process.argv[2]
assert(root)
const isPublic = root === '--verify'
const get = (path: string) => readFileSync(path, 'utf8').trim()
const number = z.int().nonnegative()
const hash = z.string().regex(/^[0-9a-f]{64}$/u)
const observationFields = z.strictObject({
  cases: number.max(20), otherVersion: number.max(20), issued: z.boolean(), delivered: z.boolean(),
  previews: number.max(2), sameRejected: number.max(1),
})
const logsRetry = localStudy || revisionStudy
const observation = (logsRetry ? observationFields.extend({ retry: observationFields.optional() })
  : observationFields).optional()
const row = z.strictObject({
  observed: observation,
  unavailable: number.optional(), proposals: z.array(edit.nullable()).min(1).max(2).optional(),
  investigation: z.strictObject({
    initial: diagnostic,
    expansions: z.array(z.strictObject({ ids: z.array(z.int().positive()).max(2), digest: hash, assessment: assessmentSchema.optional() })).min(1).max(2),
  }).optional(),
  probe: z.strictObject({ memory: z.string().max(8000), stored: z.string(),
    retryInput: z.string().max(8000).refine(() => logsRetry).optional(), }).optional(),
  id: z.string(), phase: z.enum(['initial', 'backport', 'repeat', 'followup']), input: hash, chars: number.max(8000),
  checked: z.boolean(), adapt: z.boolean(), recall: hash,
  attempts: z.array(z.strictObject({ patch: edit.nullable(), verdict: z.string(), fault: diagnostic.optional(), review: reviewSchema.optional() })).min(1).max(2),
})
const totals = z.strictObject({
  replayed: z.literal(2).optional(), nonStopCall: number.positive().optional(), shared: number.max(contextStudy ? 4 : 2).optional(), arm: z.enum(arms), project: z.string(), trial: number.max(2), tokens: number, cached: number,
  calls: number.max(300), counters: z.strictObject({
    actor: number, selector: number, preflight: number, reflection: number, consolidation: number,
  }),
})
type Arm = typeof arms[number]
const detail = z.strictObject({
  ...totals.shape, truncated: number.max(300).optional(), reasoning: number.optional(), rows: z.array(z.strictObject({
    observed: observation, unavailable: number.optional(), hypothesisVisible: z.boolean().optional(),
    failedText: z.boolean().optional(), saved: z.boolean().optional(), visible: z.boolean().optional(),
    id: row.shape.id, phase: row.shape.phase, input: hash, chars: row.shape.chars, checked: z.boolean(), adapt: z.boolean(),
    attempts: z.array(z.strictObject({ edit: hash.nullable(), proposed: hash.nullable().optional(),
      context: z.strictObject({
        decision: assessmentSchema.shape.decision.optional(),
        retry: z.strictObject({ chars: number.max(8000), digest: hash }).refine(() => logsRetry).optional(),
        events: number.max(24).optional(), citedEvent: number.positive().max(24).optional(), reached: z.boolean().optional(),
        reads: number.max(2), review: z.boolean(), observed: z.boolean(), evidence: hash, selection: hash,
      }).optional(), verdict: z.enum([
      'passed', 'invalid edit', 'regression failed', 'syntax error', 'unsupported import', 'unsupported call',
    ]) })).min(1).max(2),
  })),
})
type Detail = z.infer<typeof detail>
const verified = new Replay<ReturnType<typeof evaluate>>(contrastStudy ? 256 : 1)
const sources = new Replay<ReturnType<typeof inspect>>(contrastStudy ? 256 : 1)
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
  if (meta.replayed) {
    assert(conditionStudy && !meta.nonStopCall && meta.shared === 0)
    const prefix = readLedger(join(dirname(folder), 'interrupted-cold', basename(folder), 'calls.sqlite'))
    assert.equal(prefix.length, meta.replayed)
    records.unshift(...prefix)
  }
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
  let tokens = 0, cached = 0, unavailable = 0, truncated = 0, reasoning = 0
  for (const [i, value] of records.entries()) {
    if (i + 1 === meta.nonStopCall) continue
    assert(typeof value === 'string')
    const raw = JSON.parse(value)
    if (conditionStudy && raw.unavailable) {
      z.object({ model: z.literal(model), input: z.literal(0), output: z.literal(0), unavailable: z.enum(['gateway', 'timeout']) }).parse(raw)
      unavailable++
      continue
    }
    const cost = z.object({ model: z.literal(model), input: number.positive(), output: number.positive(),
      cachedInput: number.optional(), truncated: z.literal(true).optional(), reasoning: number.optional() }).parse(raw)
    if (revisionStudy) {
      checkCompletion(cost)
      if (cost.truncated) truncated++
      reasoning += cost.reasoning ?? 0
    }
    tokens += cost.input + cost.output
    cached += cost.cachedInput ?? 0
  }
  assert(tokens === meta.tokens && cached === meta.cached)
  return { unavailable, ...(revisionStudy ? { truncated, reasoning } : {}) }
}

function audit(arm: Arm, trial: number, project: string) {
  const folder = join(root!, [arm, project, trial].join('-'))
  const meta = totals.parse(JSON.parse(get(join(folder, 'done.json'))))
  const { unavailable, ...usage } = ledger(folder, meta)
  const jobs = schedule(project, trial)
  const priorConditions = new Map<string, string>()
  const priorFailures = new Map<string, string>()
  const priorEdits = new Map<string, string>()
  const rows = get(join(folder, 'rows.jsonl')).split('\n').map((line, i) => {
    const { recall, attempts, proposals, investigation, probe, ...rest } = row.parse(JSON.parse(line))
    assert.equal(proposals?.length, conditionStudy ? attempts.length : undefined)
    const job = jobs[i]!
    const context = source(dirname(root!), job).context
    assert.equal(rest.input, digest(JSON.stringify([job.text, context])))
    assert.equal(rest.chars === 0, recall === digest(''))
    assert.equal(!!probe, patches)
    assert.equal(!!investigation, contextStudy)
    if (probe?.retryInput !== undefined) assert(attempts.length === 2)
    const version = job.id + '/' + job.version
    const baseline = investigation && sources.match(version, investigation.initial, () => inspect(dirname(root!), job), x => x.initial)
    if (investigation) {
      assert.equal(investigation.expansions.length, attempts.length)
    }
    const coverage: { hypothesisVisible?: boolean; failedText?: boolean; saved?: boolean; visible?: boolean } = {}
    if (probe) {
      assert.equal(digest(probe.memory), recall)
      assert.equal(probe.memory.length, rest.chars)
      const last = attempts.at(-1)!
      if (investigation && job.phase === 'initial' && last.review) {
        priorConditions.set(job.id, last.review.hypothesis.appliesWhen)
      }
      if (investigation && job.phase === 'repeat' && priorConditions.has(job.id)) {
        coverage.hypothesisVisible = containsReplacement(probe.memory, priorConditions.get(job.id)!)
      }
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
    return { ...rest, ...coverage, attempts: attempts.map(({ patch, verdict, fault, review }, n) => {
      const edit = patch && digest(JSON.stringify(patch))
      const key = [job.id, job.version, edit].join('/')
      verified.match(key, { verdict, ...(fault ? { fault } : {}) }, () => evaluate(dirname(root!), job, patch))
      if (!investigation) return { edit, verdict }
      const { ids, digest: selection, assessment } = investigation.expansions[n]!
      const excerpts = baseline!.inquiry.expand({ read: ids })
      assert.equal(ids.length, excerpts.length)
      assert.equal(digest(JSON.stringify(excerpts)), selection)
      const retry = n === 1 ? probe?.retryInput : undefined
      if (retry !== undefined) {
        assert(logsRetry && arm === 'mindmem' && rest.observed && 'retry' in rest.observed && rest.observed.retry)
      }
      if (assessment) {
        assert(trustStudy && probe)
        assert.deepEqual(baseline!.inquiry.assess({ read: ids, assessment }, retry ?? probe.memory, context), assessment)
      }
      const prior = attempts[n - 1]?.fault
      const basis = prior ? { stage: 'rejected', ...prior } : { stage: 'original', ...investigation.initial }
      if (review) assert.deepEqual(review.basis, basis)
      if (logsRetry && review?.hypothesis.cause) {
        assert(review.hypothesis.cause.event >= (basis.execution?.failure?.firstEvent ?? 1))
      }
      return { edit, ...auditProposal(context, proposals?.[n], patch), verdict, context: {
        ...(assessment ? { decision: assessment.decision } : {}),
        ...(retry !== undefined ? { retry: { chars: retry.length, digest: digest(retry) } } : {}),
        ...(pathStudy ? { events: basis.execution?.lines.length ?? 0,
          ...(review?.hypothesis.cause ? { citedEvent: review.hypothesis.cause.event } : {}),
          ...(fault?.execution?.edit ? { reached: fault.execution.edit.reached } : {}) } : {}),
        reads: ids.length, review: !!review, observed: !!fault, selection,
        evidence: digest(JSON.stringify({ basis, fault, review, assessment })),
      } }
    }) }
  })
  assert.equal(rows.reduce((n,r) => n + (r.unavailable ?? 0), 0), unavailable)
  return detail.parse({ ...meta, ...usage, rows })
}

const code = (r: Detail['rows'][number]) => r.attempts.map(a => a.verdict === 'passed' ? 'p' : 'f').join('')
function validate(d: Detail, arm: Arm, trial: number, project: string) {
  assert(d.arm === arm && d.project === project && d.trial === trial)
  assert.equal(d.truncated !== undefined, revisionStudy)
  assert.equal(d.reasoning !== undefined, revisionStudy)
  if (revisionStudy) assert(d.truncated! <= d.calls && d.reasoning! <= d.tokens)
  const jobs = schedule(project, trial)
  if (d.replayed) assert(conditionStudy && !d.shared && d.rows[0]!.attempts[0]!.verdict !== 'passed')
  assert.equal(d.rows.length, jobs.length)
  assert.equal(d.rows[0]!.chars, 0)
  for (const [i, item] of d.rows.entries()) {
    const job = jobs[i]!
    assert.equal(item.unavailable !== undefined, conditionStudy)
    assert.equal(item.observed !== undefined, observedStudy)
    if (item.observed) {
      const { cases, otherVersion, issued, delivered, previews, sameRejected } = item.observed
      assert(otherVersion <= cases && sameRejected <= previews && previews <= item.attempts.length)
      if (cases) assert(arm === 'mindmem' && job.phase !== 'initial')
      if ('retry' in item.observed && item.observed.retry) {
        const retry = observationFields.parse(item.observed.retry)
        assert(logsRetry && arm === 'mindmem' && item.attempts.length === 2 && item.attempts[0]!.verdict !== 'passed')
        assert(!retry.previews && !retry.sameRejected && retry.otherVersion <= retry.cases)
        if (retry.cases) assert(job.phase !== 'initial')
        if (retry.issued) assert(retry.cases > 0)
        if (retry.delivered) assert(retry.issued)
      }
      if (issued) assert(cases > 0)
      if (delivered) assert(issued && item.chars > 0)
      if (sameRejected) assert(item.attempts.length === 2 && item.attempts[0]!.verdict === 'regression failed')
    }
    assert(item.id === job.id && item.phase === job.phase)
    const key = job.id + '/' + job.version
    assert.equal(inputs.get(key) ?? item.input, item.input)
    inputs.set(key, item.input)
    if (patches) {
      const initial = d.rows.find(r => r.id === job.id && r.phase === 'initial')!
      const passed = code(initial).endsWith('p')
      assert.equal(item.saved !== undefined, job.phase === 'initial' && passed)
      assert.equal(item.visible !== undefined, job.phase !== 'initial' && passed)
      assert.equal(item.failedText !== undefined, recovery && (job.phase === 'initial' || job.phase === 'repeat') && !passed && !!initial.attempts[0]!.edit)
      if (item.visible || (job.phase === 'repeat' && item.failedText)) assert(item.chars > 0)
    }
    if (item.checked) assert((arm === 'mindmem' || (patches && arm === 'previous')) && item.chars > 0)
    if (item.adapt) assert(item.checked)
    for (const [n, a] of item.attempts.entries()) {
      assert.equal(a.proposed !== undefined, conditionStudy)
      if (conditionStudy) assert.equal(a.proposed === null, a.edit === null)
      assert.equal(!!a.context, contextStudy)
      assert.equal(a.context?.events !== undefined, pathStudy)
      if (a.context?.citedEvent) assert(a.context.review && a.context.citedEvent <= a.context.events!)
      if (a.context?.reached !== undefined) assert(pathStudy && a.context.observed && a.verdict === 'regression failed')
      const reassessed = logsRetry && n === 1 && item.observed && 'retry' in item.observed && !!item.observed.retry
      const retry = a.context?.retry
      if (retry) {
        assert(reassessed && arm === 'mindmem')
        assert.equal(retry.chars === 0, retry.digest === digest(''))
        if (item.phase === 'initial') assert.equal(retry.chars, 0)
      }
      if (reassessed && !retry) {
        // The first local trajectory preceded separate input logging. No citation requires reconstruction.
        assert(localStudy && !a.context?.decision)
      }
      if (a.context?.decision) assert(trustStudy && (retry?.chars ?? item.chars) > 0)
      if (!a.edit) assert.equal(a.verdict, 'invalid edit')
    }
    const initial = d.rows.find(r => r.id === job.id && r.phase === 'initial')!
    assert.equal(item.hypothesisVisible !== undefined, contextStudy && job.phase === 'repeat' && !!initial.attempts.at(-1)?.context?.review)
  }
  const { actor, preflight } = d.counters
  if (d.nonStopCall !== undefined) {
    assert(recovery && !contextStudy && !['default', 'coding'].includes(arm) && d.shared !== undefined && actor === d.calls + d.shared)
    checkInterruptedActor(d.rows.flatMap(r => r.attempts), d.shared, d.nonStopCall)
  }
  assert.equal(grade(d.rows.map(code)).attempts, actor)
  if (arm !== 'mindmem' && (!patches || arm !== 'previous')) assert.equal(preflight, 0)
  assert.equal(d.shared !== undefined, patches)
  const sdk = arm === 'default' || arm === 'coding'
  assert.equal(d.calls + (d.shared ?? 0), Object.values(d.counters).reduce((a, b) => a + b, 0) + (sdk ? jobs.length : 0) + (contextStudy ? actor : 0))
}

function summarize(group: Detail[]) {
  const main = (r: Detail['rows'][number]) => r.phase !== 'followup'
  const all = group.flatMap(d => d.rows)
  const jobs = all.filter(main)
  const phase = (name: string) => grade(jobs.filter(x => x.phase === name).map(code))
  const repeats = jobs.filter(x => x.phase === 'repeat')
  const eligible = repeats.filter(x => jobs.some(y => y.id === x.id && y.phase === 'initial' && code(y).endsWith('p')))
  const exact = eligible.filter(x => code(x) === 'p' && jobs.some(y =>
    y.id === x.id && y.phase === 'initial' && y.attempts.at(-1)!.edit === x.attempts[0]!.edit))
  const sum = (f: (d: Detail) => number) => group.reduce((a, b) => a + f(b), 0)
  return { ...grade(jobs.map(code)), initial: phase('initial'), backport: phase('backport'), repeat: phase('repeat').first,
    repeated: phase('repeat'), projects: group.map(d => grade(d.rows.filter(main).map(code)).first),
    cold: grade(group.map(d => code(d.rows[0]!))), warm: grade(group.flatMap(d => d.rows.slice(1).filter(main).map(code))),
    ...(pathStudy ? {
      eventCitations: jobs.flatMap(j => j.attempts).filter(a => a.context?.citedEvent).length,
      measuredRetries: jobs.filter(j => j.attempts[0]?.context?.reached !== undefined).length,
      missedEdits: jobs.filter(j => j.attempts[0]?.context?.reached === false).length,
    } : {}),
    ...(trustStudy ? {
      ...(!pathStudy && !coldControl ? { followup: grade(all.filter(r => !main(r)).map(code)) } : {}),
      decisions: Object.fromEntries(assessmentSchema.shape.decision.options.map(decision =>
        [decision, all.filter(r => r.attempts[0]!.context?.decision === decision).length])),
    } : {}),
    ...(contextStudy ? {
      ...contextStats(jobs.map(r => r.attempts.map(a => a.context!))),
      conditions: repeats.filter(r => r.hypothesisVisible !== undefined).length,
      conditionVisible: repeats.filter(r => r.hypothesisVisible).length,
    } : {}),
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
    ...(observedStudy ? {
      synthesisInputs: jobs.filter(r => r.observed!.cases).length,
      changedRevisionInputs: jobs.filter(r => r.observed!.otherVersion).length,
      synthesisIssued: jobs.filter(r => r.observed!.issued).length,
      synthesisDelivered: jobs.filter(r => r.observed!.delivered).length,
      draftPreviews: jobs.reduce((total, r) => total + r.observed!.previews, 0),
      duplicatePreviews: jobs.filter(r => r.observed!.sameRejected).length,
    } : {}),
    ...(conditionStudy ? {
      unavailable: jobs.reduce((n,r) => n + r.unavailable!, 0),
      compacted: jobs.filter(r => r.attempts[0]!.edit !== r.attempts[0]!.proposed).length,
    } : {}),
    ...(revisionStudy ? { truncated: sum(d => d.truncated!), reasoning: sum(d => d.reasoning!) } : {}),
    firstInvalid: jobs.filter(r => r.attempts[0]!.verdict === 'invalid edit').length,
    invalid: jobs.flatMap(r => r.attempts).filter(a => a.verdict === 'invalid edit').length,
    checked: jobs.filter(x => x.checked).length, adapt: jobs.filter(x => x.adapt).length,
    preflight: sum(d => d.counters.preflight), requests: sum(d => d.calls), tokens: sum(d => d.tokens), cached: sum(d => d.cached) }
}
const prior = isPublic ? JSON.parse(get(process.argv[3]!)) : undefined
const versions = prior ? z.record(z.string(), hash).parse(prior.versions) :
  Object.fromEntries(get(join(root, 'versions')).split('\n').map(l => l.split('  ')).map(([v, name]) => [name, hash.parse(v)]))
assert.equal(versions['research/fidelity/repair/' + manifest], digest(readFileSync(new URL(manifest, import.meta.url), 'utf8')))
if (revisionStudy) {
  const study = reconsiderStudy ? 'reconsider' : 'revision'
  for (const name of [study + '/protocol.md', study + '/requirements.txt']) {
    assert.equal(versions['research/fidelity/repair/' + name], digest(readFileSync(new URL(name, import.meta.url), 'utf8')))
  }
}
// A replacement control must reuse every paired cold response from the original run.
const referencePath = process.argv[isPublic ? 4 : 3]
const reference = referencePath ? get(referencePath) : undefined
const original = reference && JSON.parse(reference)
if (reference !== undefined) {
  assert(contextStudy && original.model === model)
  assert.equal(original.versions['research/fidelity/repair/' + manifest], versions['research/fidelity/repair/' + manifest])
}
const records: Detail[] = []
function collect(arm: Arm) {
  return [0, 1, 2].map(trial => summarize(projects.map(project => {
    const frozen = trustStudy && original && (arm === 'default' || arm === 'coding' || (retentionStudy && arm === 'previous'))
    const d = frozen ? detail.parse(original.records.find((r: Detail) =>
      r.arm === arm && r.trial === trial && r.project === project))
      : prior ? detail.parse(prior.records[records.length]) : audit(arm, trial, project)
    validate(d, arm, trial, project)
    if (original) {
      const paired = detail.parse(original.records.find((r: Detail) =>
        r.arm === 'mindmem' && r.trial === trial && r.project === project))
      assert.equal(d.rows[0]!.input, paired.rows[0]!.input)
      assert.deepEqual(d.rows[0]!.attempts, paired.rows[0]!.attempts)
      if (!frozen) assert.equal(d.shared, d.rows[0]!.attempts.length * 2)
    }
    if (!frozen) records.push(d)
    return d
  })))
}

if (retentionStudy) {
  assert(reference && !original.pairedWith)
  assert.deepEqual(original.projects, projects)
} else if (pathStudy || coldControl) assert(!reference)
const groups = coldControl ? ['mindmem'] as const : original && !trustStudy ? ['previous'] as const : arms
const results = Object.fromEntries(groups.map(arm => [arm, collect(arm)])) as Record<Arm, ReturnType<typeof summarize>[]>
if (patches && !original) {
  for (const project of projects) for (const trial of [0, 1, 2]) {
    const group = records.filter(d => d.project === project && d.trial === trial)
    assert.equal(group.length, groups.length)
    assert.equal(group.filter(d => d.shared === 0).length, 1)
    for (const d of group) {
      const attempts = d.rows[0]!.attempts
      assert.deepEqual(coldAttempts(attempts), coldAttempts(group[0]!.rows[0]!.attempts))
      assert(d.shared === 0 || d.shared === attempts.length * (contextStudy ? 2 : 1))
    }
  }
}
function comparison() {
  if (coldControl) return { coldControl: true }
  if (reference !== undefined && !trustStudy) return { controlFor: digest(reference) }
  const contrasts = Object.fromEntries(arms.slice(1).map(arm => [arm, compare(results.mindmem, results[arm], projects.length)]))
  if (original) {
    if (retentionStudy) assert.deepEqual(results.previous, original.results.previous)
    assert.deepEqual(results.default, original.results.default)
    assert.deepEqual(results.coding, original.results.coding)
  }
  return { ...(reference === undefined ? {} : { pairedWith: digest(reference) }), contrasts, stable: contrasts.default!.stable && contrasts.coding!.stable }
}
const summary = { model, versions, projects, results, ...comparison() }
const report = { ...summary, records }
if (prior) {
  assert.deepEqual(prior, report)
  console.log(records.length, 'trajectories verified')
} else {
  console.error(verified.size, 'distinct verdicts checked')
  // Keep one trajectory per line for inspection and deterministic diffs.
  const header = JSON.stringify(summary, null, 2)
  console.log(header.slice(0, -2) + ',\n  "records": [\n    ' + records.map(r => JSON.stringify(r)).join(',\n    ') + '\n  ]\n}')
}
