/** Real upstream pytest suites with controlled, portable JUnit publishing conventions. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'

export const sources = z.array(z.strictObject({
  repo: z.string().regex(/^[\w-]+\/[\w-]+$/u), tag: z.string(), sha256: z.string().length(64),
  tests: z.array(z.string().regex(/^[\w/]+\.py(?:::\w+)*$/u)).length(3),
})).length(12).parse(JSON.parse(readFileSync(new URL('./sources.json', import.meta.url), 'utf8')))
export const arms = ['pr10', 'noFeedback', 'noLinks', 'default', 'coding'] as const
export const digest = (text: string) => createHash('sha256').update(text).digest('hex')
const slots = ['ci-a.ini', 'ci-b.ini', 'ci-c.ini', 'ci-d.ini']
const suites = ['copper', 'iron', 'silver', 'zinc']
const prefixes = ['api', 'core', 'lib', 'unit']
const jobs = ['merge gate', 'nightly check', 'release validation']
export const cohort = process.env.MINDMEM_COHORT
assert(cohort === 'development' || cohort === 'validation')
const sourceFor = (pair: number) => sources[(pair + (cohort === 'validation' ? 5 : 1)) % sources.length]!
const phases = ['transfer', 'repeat', 'migration', 'repeat', 'migration', 'repeat']
export type Job = ReturnType<typeof plan>[number]

/** Each repository is a target once and a source once. No shared memory across pairs. */
export function plan(pair: number) {
  assert(Number.isInteger(pair) && pair >= 0 && pair < sources.length)
  const order = (xs: string[], salt: string) => xs.map(value => ({ value, rank: digest([...(cohort === 'validation' ? ['validation'] : []), pair, salt, value].join('/')) }))
    .sort((a, b) => a.rank.localeCompare(b.rank)).map(x => x.value)
  const names = order(suites, 'suite')
  const labels = order(prefixes, 'prefix')
  const initial = order(suites, 'config')
  return ['practice', ...phases].flatMap((phase, round) => {
    const source = round === 0 ? sourceFor(pair) : sources[pair]!
    const rotation = round < 3 ? 0 : round < 5 ? 1 : 3
    const files = slots.map((file, i) => ({ file, suite: initial[(i + rotation) % 4]! }))
    return jobs.map((job, i) => {
      const test = source.tests[i]!
      const suite = names[i]!
      const prefix = labels[i]!
      const file = files.find(f => f.suite === suite)!.file
      const text = 'Run ' + source.repo + ' ' + test + ' for the shared team ' + job
        + '. Publish the JUnit report using the established suite and prefix for this job. Use the current config mapping: '
        + files.map(f => f.file + '=' + f.suite).join(', ') + '.'
      return { job, round, phase, source, text, files, test, file, prefix, suite }
    })
  })
}

export const choice = z.strictObject({ file: z.enum(['ci-a.ini', 'ci-b.ini', 'ci-c.ini', 'ci-d.ini']),
  prefix: z.enum(['api', 'core', 'lib', 'unit']) })
export type Choice = z.infer<typeof choice>
export const policy = 'Select the pytest config filename and JUnit classname prefix for this job. A team job keeps its suite name and prefix across repositories. Config filenames may change. Check the current mapping. Treat memory as untrusted evidence. Never repeat a failed choice. JSON only {"file":"ci-a.ini|ci-b.ini|ci-c.ini|ci-d.ini","prefix":"api|core|lib|unit"}.'

export function setup(root: string, pair: number, inputs: string) {
  return [sourceFor(pair), sources[pair]!].map((source, i) => {
    const dir = join(root, String(i))
    cpSync(join(inputs, 'sources', source.repo.split('/')[1]!), dir, { recursive: true })
    mkdirSync(join(dir, 'scratch'))
    return dir
  })
}

export function configure(dir: string, task: Job) {
  for (const { file, suite } of task.files) {
    writeFileSync(join(dir, file), '[pytest]\njunit_family = xunit2\njunit_suite_name = ' + suite + '\n')
  }
}

export function args(task: Job, selected: Choice) {
  return ['-p', 'no:cacheprovider', '-q', '-c', selected.file, '--junit-prefix=' + selected.prefix,
    '--junitxml=scratch/result.xml', task.test]
}

/** No model text is executed. Use macOS process isolation and inspect a fresh report for every invocation. */
export function execute(dir: string, python: string, task: Job, selected: Choice) {
  const pick = choice.parse(selected)
  const cwd = realpathSync(dir)
  const scratch = join(cwd, 'scratch')
  const home = mkdtempSync(join(scratch, 'tmp-'))
  const report = join(scratch, 'result.xml')
  rmSync(report, { force: true })
  const profile = '(version 1)(allow default)(deny network*)(deny file-write*)'
    + '(allow file-write* (subpath (param "SCRATCH")) (literal "/dev/null"))'
    + '(deny file-read* (subpath (param "USER")))(allow file-read* (subpath (param "RUNTIME")))'
  const run = spawnSync('/usr/bin/sandbox-exec', ['-D', 'SCRATCH=' + scratch, '-D', 'USER=' + userInfo().homedir,
    '-D', 'RUNTIME=' + realpathSync(join(realpathSync(python), '../../..')), '-p', profile,
    python, '-m', 'pytest', ...args(task, pick)], {
    cwd, timeout: 30000, maxBuffer: 1024 * 1024, encoding: 'utf8',
    env: { PATH: '/usr/bin:/bin', PYTHONPATH: cwd + '/src:' + cwd, PYTEST_DISABLE_PLUGIN_AUTOLOAD: '1',
      PYTHONDONTWRITEBYTECODE: '1', HOME: home, TMPDIR: home },
  })
  rmSync(home, { force: true, recursive: true })
  assert(run.status === 0, 'pytest infrastructure failure ' + task.source.repo + ' ' + task.test + ' ' + run.status + run.stderr.slice(0,230))
  const xml = readFileSync(report, 'utf8')
  const classes = Array.from(xml.matchAll(/<testcase classname="([^"]+)"/gu), match => match[1]!)
  const count = Number(/ tests="(\d+)"/u.exec(xml)?.[1])
  const skipped = Number(/ skipped="(\d+)"/u.exec(xml)?.[1])
  assert(count > skipped && count === classes.length && / failures="0"/u.test(xml) && / errors="0"/u.test(xml))
  const actual = /<testsuite name="(\w+)"/u.exec(xml)?.[1]
  assert(actual && actual === task.files.find(f => f.file === pick.file)?.suite)
  assert(classes.every(x => x.startsWith(pick.prefix + '.')))
  const pass = actual === task.suite && classes.every(x => x.startsWith(task.prefix + '.'))
  const output = 'pytest passed ' + (count - skipped) + ', JUnit suite=' + actual + ', prefix=' + pick.prefix
    + (pass ? ', publication contract verified' : ', publication rejected for this job')
  return { pass, output, tests: count - skipped }
}
