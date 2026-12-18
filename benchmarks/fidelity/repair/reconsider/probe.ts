/** One shot at the same rejected edit. The raw answer and the ledger stay outside the checkout. */
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { preparePatchDiagnosis } from '../../../../src/investigation.ts'
import { metered } from '../../compare.ts'
import { model, type Cost, type Message } from '../../../v38/live-gateway.ts'
import { checkedEdit, digest, edit, evaluate, inspect, planFor, reconsiderStudy, schedule, source, structuredActor } from '../jobs.ts'

const [mode, folder, project, trial, variant] = process.argv.slice(2)
assert(reconsiderStudy && folder && project && trial && variant && ['check', 'sample', 'verify'].includes(mode!))
assert(variant === 'before' || variant === 'current')
const root = new URL('../../../../', import.meta.url)
const files = ['src/investigation.ts', 'plugins/mindmem/runner/observe.py', 'plugins/mindmem/runner/isolate.py']
const code = digest(files.map(f => readFileSync(new URL(f, root), 'utf8')).join(''))
assert.equal(code, variant === 'before'
  ? 'de38f8233c9d50e8eba44dd6e1177320558cdade1b46aaf5a85f4f7b597e82a1'
  : '206292e4aa3eef954c5a28c9d87cfe93abf864ccf008d10dd9d92449b2021be6')
const inputs = realpathSync(folder)
assert(!(inputs + '/').startsWith(fileURLToPath(root)))
const job = schedule(project, Number(trial))[0]!
assert(job.phase === 'initial' && trial === String(Number(trial)))
const seed = edit.parse(JSON.parse(readFileSync(new URL('failures.json', import.meta.url), 'utf8'))[job.id])
const { context, file } = source(inputs, job)
const plan = planFor(context)
assert.deepEqual(plan.resolve(seed), { edit: seed })
const { initial, inquiry } = inspect(inputs, job)
const failed = evaluate(inputs, job, seed)
assert(failed.verdict === 'regression failed' && failed.fault?.execution?.edit?.reached)
const diagnosis = preparePatchDiagnosis(initial, failed.fault)
const moved = diagnosis.rejected?.failure?.moved ?? diagnosis.rejected?.assertion?.moved
if (variant === 'current') assert.equal(moved, 'later')
const input = {
  task: job.text, context,
  constraints: { window: plan.window, instruction: plan.instruction, correction: plan.retry(seed, 'regression') },
  memory: '', attempts: [{ patch: seed, verdict: failed.verdict }],
}
const messages: Message[] = [
  { role: 'system', content: [structuredActor, inquiry.analysisInstruction, diagnosis.coordinates, diagnosis.analysis, diagnosis.format].join(' ') },
  { role: 'user', content: JSON.stringify({ ...input, basis: diagnosis.evidence, expanded: [] }) },
]
const hash = (value: unknown) => digest(JSON.stringify(value))
const prompt = hash(messages)
const base = { project, trial: Number(trial), variant, code, source: digest(file), seed: hash(seed), input: hash(input), prompt,
  moved, reachedInAssertion: diagnosis.rejected?.reachedInAssertion }
if (mode === 'check') {
  console.log(JSON.stringify(base))
} else {
  const dir = join(inputs, 'probes', [project, trial, variant].join('-'))
  const ledger = join(dir, 'calls.sqlite')
  const draft = join(dir, 'draft.json')
  if (mode === 'sample') {
    assert(process.env.MINDMEM_REPAIR_LIVE === 'yes' && !process.env.MAGPIE_GATEWAY_KEY)
    mkdirSync(dir, { mode: 0o700 })
    const meter = metered(ledger, true)
    try {
      const { content } = await meter.send(messages, 4096, undefined, true)
      meter.check()
      writeFileSync(draft, JSON.stringify({ prompt, content }), { flag: 'wx', mode: 0o600 })
    } finally { meter.close() }
  }
  const db = new DatabaseSync(ledger, { readOnly: true })
  const entries = db.prepare('SELECT cost FROM attempts').all()
  db.close()
  assert.equal(entries.length, 1)
  const cost: Cost = JSON.parse(String(entries[0]!.cost))
  const record = JSON.parse(readFileSync(draft, 'utf8'))
  assert(record.prompt === prompt && typeof record.content === 'string' && model === cost.model)
  assert(!(cost.unavailable || cost.truncated) || record.content === '')
  const response = diagnosis.read(record.content)
  const patch = checkedEdit(context, edit.safeParse(response?.patch).data ?? null)
  const result = evaluate(inputs, job, patch)
  const row = { ...base, answer: digest(record.content), edit: patch && hash(patch), reviewed: !!response?.review,
    cited: !!response?.review?.hypothesis.cause, verdict: result.verdict, cost }
  const path = join(dir, 'row.json')
  if (mode === 'sample') writeFileSync(path, JSON.stringify(row), { flag: 'wx', mode: 0o600 })
  else assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), JSON.parse(JSON.stringify(row)))
  console.log(JSON.stringify(row))
}
