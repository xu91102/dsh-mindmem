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
export function compare(full: Trial[], other: Trial[]) {
  assert(full.length === 3 && other.length === 3)
  assert([...full, ...other].every(t => t.projects.length === 14))
  const perRun = full.map((a, i) => {
    const b = other[i]!
    return a.first > b.first && a.repeat > b.repeat && a.passed >= b.passed
  })
  const differences = full[0]!.projects.map((_, i) =>
    full.reduce((sum, trial, t) => sum + trial.projects[i]! - other[t]!.projects[i]!, 0))
  const test = signTest(differences)
  return { ...test, differences, perRun, stable: perRun.every(Boolean) && test.wins > test.losses && test.p < 0.025 }
}
