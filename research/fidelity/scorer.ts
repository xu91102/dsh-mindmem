/** Pure scoring and formatting utilities for multi-turn fidelity and task-aware benchmarks. */

export interface ParamCaseResult {
  id: string
  recalledText: string
  requiredParams: readonly string[]
  forbiddenSuperseded: readonly string[]
}

export interface OverrideCaseResult {
  id: string
  recalledText: string
  storedText: string
  requiredParams: readonly string[]
  forbiddenTemporary: readonly string[]
}

export interface TaskLessonCaseResult {
  id: string
  expectCapture: boolean
  captured: boolean
  recalledText: string
  requiredTerms: readonly string[]
}

export interface StalenessCaseResult {
  id: string
  expectedPath: string
  detectedStalePaths: readonly string[]
}

export interface FidelityOutcome {
  id: string
  passed: boolean
  missing: string[]
  leaked: string[]
}

export interface FidelitySummary {
  paramFidelityRate: number
  overrideRecoveryRate: number
  taskLessonCaptureRate: number
  failedTurnFalseStoreRate: number
  stalenessDetectionRate: number | null
  paramCases: FidelityOutcome[]
  overrideCases: FidelityOutcome[]
  positiveLessonCases: FidelityOutcome[]
  negativeLessonCases: FidelityOutcome[]
  stalenessCases: FidelityOutcome[]
  totalTokens?: number
  cachedTokens?: number
}

function rate(hits: number, total: number): number {
  return total ? hits / total : 0
}

export function scoreParameterFidelity(cases: readonly ParamCaseResult[]): FidelityOutcome[] {
  return cases.map(({ id, recalledText, requiredParams, forbiddenSuperseded }) => {
    const missing = requiredParams.filter(param => !recalledText.includes(param))
    const leaked = forbiddenSuperseded.filter(param => recalledText.includes(param))
    return { id, passed: !missing.length && !leaked.length, missing, leaked }
  })
}

export function scoreOverrideRecovery(cases: readonly OverrideCaseResult[]): FidelityOutcome[] {
  return cases.map(({ id, recalledText, storedText, requiredParams, forbiddenTemporary }) => {
    const missing = requiredParams.filter(param => !recalledText.includes(param))
    const leaked = forbiddenTemporary.filter(param => recalledText.includes(param) || storedText.includes(param))
    return { id, passed: !missing.length && !leaked.length, missing, leaked }
  })
}

export function scoreTaskLessons(cases: readonly TaskLessonCaseResult[]): {
  positive: FidelityOutcome[]
  negative: FidelityOutcome[]
} {
  const positive: FidelityOutcome[] = []
  const negative: FidelityOutcome[] = []
  for (const row of cases) {
    if (row.expectCapture) {
      const missing = [
        ...(row.captured ? [] : ['<not captured>']),
        ...row.requiredTerms.filter(term => !row.recalledText.includes(term)),
      ]
      positive.push({ id: row.id, passed: !missing.length, missing, leaked: [] })
    } else {
      const leaked = row.captured ? ['<false store on guarded turn>'] : []
      negative.push({ id: row.id, passed: !leaked.length, missing: [], leaked })
    }
  }
  return { positive, negative }
}

export function scoreStaleness(cases: readonly StalenessCaseResult[]): FidelityOutcome[] {
  return cases.map(({ id, expectedPath, detectedStalePaths }) => {
    const found = detectedStalePaths.includes(expectedPath)
    return { id, passed: found, missing: found ? [] : [expectedPath], leaked: [] }
  })
}

export function summarizeFidelity(input: {
  paramResults: readonly ParamCaseResult[]
  overrideResults: readonly OverrideCaseResult[]
  lessonResults: readonly TaskLessonCaseResult[]
  stalenessResults: readonly StalenessCaseResult[]
  totalTokens?: number
  cachedTokens?: number
}): FidelitySummary {
  const paramCases = scoreParameterFidelity(input.paramResults)
  const overrideCases = scoreOverrideRecovery(input.overrideResults)
  const { positive: positiveLessonCases, negative: negativeLessonCases } = scoreTaskLessons(input.lessonResults)
  const stalenessCases = scoreStaleness(input.stalenessResults)
  const falseStores = negativeLessonCases.filter(item => !item.passed).length
  return {
    paramFidelityRate: rate(paramCases.filter(item => item.passed).length, paramCases.length),
    overrideRecoveryRate: rate(overrideCases.filter(item => item.passed).length, overrideCases.length),
    taskLessonCaptureRate: rate(positiveLessonCases.filter(item => item.passed).length, positiveLessonCases.length),
    failedTurnFalseStoreRate: rate(falseStores, negativeLessonCases.length),
    stalenessDetectionRate: stalenessCases.length ? rate(stalenessCases.filter(item => item.passed).length, stalenessCases.length) : null,
    paramCases,
    overrideCases,
    positiveLessonCases,
    negativeLessonCases,
    stalenessCases,
    ...(input.totalTokens !== undefined ? { totalTokens: input.totalTokens } : {}),
    ...(input.cachedTokens !== undefined ? { cachedTokens: input.cachedTokens } : {}),
  }
}

export function formatFidelityMarkdown(arms: readonly { name: string; summary: FidelitySummary }[]): string {
  const pct = (value: number) => (value * 100).toFixed(1) + '%'
  const header = '| System | Param Fidelity | Override Recovery | Task Lesson Capture | Failed-Turn False Store ↓ | Staleness Detection | Total Tokens | Cached Input |'
  const rule = '|---|---:|---:|---:|---:|---:|---:|---:|'
  const rows = arms.map(({ name, summary }) =>
    `| ${name} | ${pct(summary.paramFidelityRate)} | ${pct(summary.overrideRecoveryRate)} | ${pct(summary.taskLessonCaptureRate)} | ${pct(summary.failedTurnFalseStoreRate)} | ${summary.stalenessDetectionRate === null ? 'N/A' : pct(summary.stalenessDetectionRate)} | ${summary.totalTokens ?? '-'} | ${summary.cachedTokens ?? '-'} |`)
  return [header, rule, ...rows].join('\n')
}
