/** Offline V9–V13 reports. Missing inputs, mixed runs and unmatched ledger entries fail the run. */
import assert from 'node:assert/strict'
import { protocol } from './study.ts'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { getEncoding } from 'js-tiktoken'
import { z } from 'zod'
import { assessmentInput } from '../blind-input.ts'
import { model } from '../live-gateway.ts'
import { pairedInterval } from '../v10/interval.ts'
import { arms, assertStudySeeds, checked, loadRank, verdict } from './io.ts'
import type { Question } from './tasks.ts'
import { extraction, json, ledger, mean, round, sum, tokens } from './results.ts'

const [dir, auto, version = 'v9'] = process.argv.slice(2)
assert(dir && auto, 'Usage: node research/v9/score.ts <private-run-directory> <private-extraction-directory>')
const root = resolve(dir)
const { study, histories, reader, local } = protocol(root, version)
const seed = readFileSync(join(root, 'seed'), 'utf8').trim()
const extractionSeed = readFileSync(join(auto, 'seed-auto'), 'utf8').trim()
assertStudySeeds(study, seed, extractionSeed)
const encoder = getEncoding('o200k_base')
type Arm = typeof arms[number]
function percentile(values: number[], p: number) {
  return values.toSorted((a, b) => a - b)[Math.ceil(p * values.length) - 1]!
}
function coverage(expected: number[], hits: number[]) {
  return expected.filter(id => hits.includes(id)).length / expected.length
}
function measure() {
  const gates = new Map<string, ReturnType<typeof ledger>>()
  const audit = (stage: string, i: number) => {
    const file = join(root, stage + '-' + Math.floor(i / 50) + '.sqlite')
    if (!gates.has(file)) gates.set(file, ledger(file))
    return gates.get(file)!
  }
  const results = histories.flatMap((history, i) => {
    const ranks = loadRank(root, i, history, study)
    const lengths = history.entries.map(e => encoder.encode(e.quote, [], []).length)
    return history.questions.map((question, j) => {
      function get(arm: Arm) {
        const key = [i, j, arm].join('-')
        const prefix = join(root, 'responses', key)
        const { selected, fixed, queryMs, structured } = ranks[arm].ranks[j]!
        if (local && arm === 'mindmem') {
          const direct = local(history.entries, question.question, 20)
          assert.equal(structured, !!direct)
          if (direct) assert.deepEqual(selected, direct.map(item => item.index))
        }
        const answer = checked(prefix + '-answer.json', 'answer', reader(history, question, selected))
        const grade = checked(prefix + '-judge.json', 'judge', assessmentInput(question, answer.content))
        audit('answer', i).check(key, answer.cost)
        audit('judge', i).check(key, grade.cost)
        return {
          recall: coverage(question.expected, selected), fixed: coverage(question.expected, fixed),
          sameWidth: coverage(question.expected, fixed.slice(0, ranks.mindmem.ranks[j]!.selected.length)),
          correct: verdict.parse(JSON.parse(grade.content)).correct,
          count: selected.length, quote: sum(selected.map(k => lengths[k]!)), input: answer.cost.input,
          ds: tokens(answer.cost), grading: tokens(grade.cost), answerMs: answer.cost.ms,
          structured, queryMs, indexMs: j ? 0 : ranks[arm].indexMs,
        }
      }
      return { i, group: question.group, chinese: /\p{Script=Han}/u.test(question.question), mindmem: get('mindmem'), mem0: get('mem0') }
    })
  })
  assert.equal(results.length, 500)
  const incompleteAttempts = sum([...gates.values()].map(g => g.finish()))
  function section(group?: Question['group']) {
    const questions = results.filter(r => !group || r.group === group)
    function aggregate(arm: Arm) {
      const rows = questions.map(q => q[arm])
      const ms = rows.map(r => r.answerMs)
      const query = rows.map(r => r.queryMs)
      const total = rows.map(r => r.queryMs + r.answerMs)
      return {
        recallPct: mean(rows.map(r => r.recall * 100)), complete: rows.filter(r => r.recall === 1).length,
        fixed20RecallPct: mean(rows.map(r => r.fixed * 100)), sameWidthPrefixRecallPct: mean(rows.map(r => r.sameWidth * 100)),
        correct: rows.filter(r => r.correct).length, wrongWithAllSources: rows.filter(r => !r.correct && r.recall === 1).length,
        meanCandidates: mean(rows.map(r => r.count)), quoteTokens: mean(rows.map(r => r.quote)), inputDS: mean(rows.map(r => r.input)),
        selectorDS: 0, selectAnswerDS: mean(rows.map(r => r.ds)), judgeDS: mean(rows.map(r => r.grading)),
        meanAnswerMs: mean(ms), p50AnswerMs: percentile(ms, 0.5), p95AnswerMs: percentile(ms, 0.95),
        p50SearchMs: round(percentile(query, 0.5)), p95SearchMs: round(percentile(query, 0.95)),
        ...(study !== 'v9' ? {
          localSubjectReads: rows.filter(r => r.structured).length, meanSearchMs: mean(query),
          meanSearchPlusAnswerMs: mean(total), p95SearchPlusAnswerMs: round(percentile(total, 0.95)),
        } : {}),
      }
    }
    return {
      questions: questions.length, mindmem: aggregate('mindmem'), mem0: aggregate('mem0'),
      ...(study !== 'v9' ? {
        accuracyGapPoints95: pairedInterval(questions, q => 100 * (Number(q.mindmem.correct) - Number(q.mem0.correct))),
        recallGapPoints95: pairedInterval(questions, q => 100 * (q.mindmem.recall - q.mem0.recall)),
        answerGapMs95: pairedInterval(questions, q => q.mindmem.answerMs - q.mem0.answerMs),
      } : {}),
      onlyMindMem: questions.filter(r => r.mindmem.correct && !r.mem0.correct).length,
      onlyMem0: questions.filter(r => r.mem0.correct && !r.mindmem.correct).length,
    }
  }
  function timeAnswers(chinese: boolean) {
    const rows = results.filter(row => row.group === 'time' && row.chinese === chinese)
    assert.equal(rows.length, 75)
    return {
      questions: rows.length,
      mindmem: rows.filter(row => row.mindmem.correct).length,
      mem0: rows.filter(row => row.mem0.correct).length,
    }
  }
  const index = (arm: Arm) => round(sum(results.map(row => row[arm].indexMs)))
  return {
    public: section('public'), temporal: section('time'), updates: section('updates'), combined: section(),
    ...(study === 'v12' || study === 'v13' ? { temporalCorrect: { zh: timeAnswers(true), en: timeAnswers(false) } } : {}),
    coldIndexMs: { histories: histories.length, turns: sum(histories.map(h => h.entries.length)),
      mindmem: index('mindmem'), mem0: index('mem0'), reductionPct: round((1 - index('mindmem') / index('mem0')) * 100) },
    incompleteAttempts,
  }
}

const natural = z.int().nonnegative()
const duration = z.number().nonnegative()
const year = z.strictObject({ days: z.literal(365), projects: z.literal(10), reopens: z.literal(12), checks: z.literal(130),
  exact: natural.max(130), lostOriginal: natural.max(130), staleAfterCorrection: natural.max(100),
  visibleAfterRemoval: natural.max(70), foreign: natural.max(130) })
const scale = () => [10000, 100000, 1000000].map(size => {
  function load(arm: Arm) {
    const schema = z.strictObject({ arm: z.literal(arm), size: z.literal(size), projects: z.literal(size / 50),
      count: z.literal(20), correct: natural.max(20), leaks: natural.max(20), bytes: z.int().positive(), p50Ms: duration, p95Ms: duration })
      .refine(row => row.p50Ms <= row.p95Ms)
    return schema.parse(json(join(root, 'scale-' + size + '-' + arm + '.json')))
  }
  const large = z.strictObject({ size: z.literal(size), queries: z.literal(100), complete: natural.max(100), indexMs: duration,
    p50Ms: duration, p95Ms: duration, peakRssKiB: z.int().positive() }).refine(row => row.p50Ms <= row.p95Ms)
  return { mindmem: load('mindmem'), mem0: load('mem0'), lexical: large.parse(json(join(root, 'large-' + size + '.json'))) }
})

console.log(JSON.stringify({
  model, mem0: '3.3.1', seed, extractionSeed, ...measure(), automatic: extraction(auto, study === 'v12' || study === 'v13'),
  ...(study === 'v9' ? {
    year: { mindmem: year.parse(json(join(root, 'year-mindmem.json'))), mem0: year.parse(json(join(root, 'year-mem0.json'))) },
    scale: scale(),
  } : { study }),
}, null, 2))
