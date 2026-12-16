import assert from 'node:assert/strict'
import { signTest } from '../oss/stats.ts'

/** A failed first edit must have a second attempt, a passing one must stop. */
export function grade(rows: string[]) {
  for (const row of rows) assert(['p', 'fp', 'ff'].includes(row))
  return { jobs: rows.length, first: rows.filter(s => s === 'p').length,
    passed: rows.filter(s => s.endsWith('p')).length, attempts: rows.join('').length }
}

interface Trial { first: number; repeat: number; passed: number; projects: number[] }

/** Test project clusters once, never count repeated jobs or runs as independent wins. */
export function compare(full: Trial[], other: Trial[], n = 14) {
  assert(full.length === 3 && other.length === 3)
  assert([...full, ...other].every(t => t.projects.length === n))
  const perRun = full.map((a, i) => {
    const b = other[i]!
    return a.first > b.first && a.repeat > b.repeat && a.passed >= b.passed
  })
  const differences = full[0]!.projects.map((_, i) =>
    full.reduce((sum, trial, t) => sum + trial.projects[i]! - other[t]!.projects[i]!, 0))
  const test = signTest(differences)
  return { ...test, differences, perRun, stable: perRun.every(Boolean) && test.wins > test.losses && test.p < 0.025 }
}

/** Literal coverage diagnostic. Paraphrases can still lead to successful repairs. */
export function containsReplacement(text: string, replacement: string) {
  const needle = replacement.trim()
  return needle.length > 0 && (text.includes(needle) || text.includes(JSON.stringify(needle).slice(1, -1)))
}

interface RepairRow { id: string; phase: string; attempts: { edit: string | null; verdict: string }[] }

/** Compare each unresolved first draft only with the original-version repeat in the same trial. */
export function recoveryStats(jobs: RepairRow[]) {
  const failures = jobs.filter(r => r.attempts[0]!.verdict !== 'passed')
  const unresolved = new Map(failures.filter(r => r.phase === 'initial' && r.attempts.at(-1)!.verdict !== 'passed')
    .map(r => [r.id, r.attempts[0]!.edit]))
  const repeated = jobs.filter(r => r.phase === 'repeat' && unresolved.has(r.id))
  const comparable = repeated.filter(r => r.attempts[0]!.edit && unresolved.get(r.id))
  return {
    firstFailures: failures.length,
    rescued: failures.filter(r => r.attempts.at(-1)!.verdict === 'passed').length,
    unresolved: unresolved.size,
    repeatFirstAfterLoss: repeated.filter(r => r.attempts[0]!.verdict === 'passed').length,
    comparable: comparable.length,
    sameFailedEdit: comparable.filter(r => r.attempts[0]!.edit === unresolved.get(r.id)).length,
  }
}

/** Only an actor-only ledger can map an interrupted call to one unique, already charged draft. */
export function checkInterruptedActor(attempts: RepairRow['attempts'], shared: number, call: number) {
  assert(Number.isSafeInteger(call) && call > 0)
  const item = attempts[shared + call - 1]
  assert(item?.edit === null && item.verdict === 'invalid edit')
}

/** Count accepted reads and typed observations, independently of whether a subsequent edit passed. */
export function contextStats(rows: { reads: number; review: boolean; observed: boolean }[][]) {
  const attempts = rows.flat()
  for (const a of attempts) assert(Number.isInteger(a.reads) && a.reads >= 0 && a.reads <= 2)
  return {
    expanded: rows.filter(r => r.some(a => a.reads > 0)).length,
    readings: attempts.reduce((total, a) => total + a.reads, 0),
    analyzed: attempts.filter(a => a.review).length,
    observedRetries: rows.filter(r => r.length === 2 && r[0]!.observed).length,
  }
}
