/** Exercise the built files across fresh CLI processes with a scripted, offline model. */
import { strict as assert } from 'node:assert'
import { spawnSync } from 'node:child_process'
import { copyFile, mkdtemp, mkdir, readFile, rm, writeFile, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bundle } from './bundle.mjs'

const desktop = process.argv[2] === '--desktop'
const target = process.argv[desktop ? 3 : 2]
if (!target) throw new Error('Supply a DSH CLI entry or --desktop and the path to the desktop executable')
const executable = desktop ? resolve(target) : process.execPath
const bin = desktop
  ? join(dirname(executable), 'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js')
  : resolve(target)
const root = fileURLToPath(new URL('../', import.meta.url))
const dir = await mkdtemp(join(tmpdir(), 'dsh-mindmem-smoke-'))
try {
  const fixture = join(dir, 'model.patch.yml')
  await bundle({ model: 'tests/fixtures/model.ts' }, dir)
  await copyFile(join(root, 'tests/fixtures/model.patch.yml'), fixture)
  const env = {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: dir, USERPROFILE: dir,
    TEMP: dir, TMP: dir, TMPDIR: dir, DSH_HOME: join(dir, '.dsh'), DSH_AGENTS_HOME: join(dir, '.agents'),
    ...(desktop && { ELECTRON_RUN_AS_NODE: '1' }),
    ...(process.env.DSH_MINDMEM_MODEL && { DSH_MINDMEM_MODEL: resolve(process.env.DSH_MINDMEM_MODEL) }),
  }
  for (const file of ['mindmem.mjs', 'sqlite.mjs', 'mindmem.patch.yml', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
    await copyFile(join(root, 'dist', file), join(dir, file))
  }
  let patch = join(dir, 'mindmem.patch.yml')
  function run(task, cwd = dir) {
    const result = spawnSync(executable, [bin, '--profile', 'headless', '--patch', patch, '--patch', fixture, task],
      { env, cwd, encoding: 'utf8', timeout: 60000, input: '', windowsHide: true })
    if (result.error) throw result.error
    assert.equal(result.status, 0, result.stderr)
    assert.doesNotMatch(result.stderr, /did not activate|mindmem:/i)
    return result.stdout.trim()
  }
  assert.equal(run('Always reuse the existing command'), 'ACK')
  assert.equal(run('Introduce a new module'), 'RECALLED')
  assert.equal(run('Remember that the new module uses blue labels. Just say OK.'), 'ACK')
  const other = join(dir, 'other')
  await mkdir(other)
  assert.equal(run('Introduce a new module', other), 'ACK')
  // Only the temporary copy is narrowed to force one of three candidates out.
  const defaults = await readFile(patch, 'utf8')
  assert.match(defaults, /maxCandidates: 20\b/)
  await writeFile(patch, defaults.replace('maxCandidates: 20', 'maxCandidates: 2'))
  assert.equal(run('memory set check Cobalt requires pnpm verify', other), 'ACK')
  assert.equal(run('memory set route Atlas ships through Cobalt', other), 'ACK')
  assert.equal(run('memory set theme Violet headings', other), 'ACK')
  assert.equal(run('Atlas?', other), 'LINKED')
  console.log('Passed recall, acknowledgement, project isolation and linked evidence in eight CLI processes.')
  if (process.platform === 'darwin' && process.env.MINDMEM_TEST_PYTHON) {
    const project = join(dir, 'app')
    await mkdir(project)
    patch = join(root, 'dist/mindmem.repair.patch.yml')
    env.MINDMEM_AGENT_PROFILE = join(await realpath(dir), 'private.json')
    await writeFile(env.MINDMEM_AGENT_PROFILE, JSON.stringify({
      root: await realpath(project), python: process.env.MINDMEM_TEST_PYTHON, file: 'subject.py', line: 2,
      test: "from subject import clean\nassert clean(None) is None\nassert clean('') == ''\nassert clean(' x ') == 'x'",
    }), { mode: 0o600 })
    const original = 'def clean(x):\n    if x:\n        return x.strip()\n    return None\n'
    await writeFile(join(project, 'subject.py'), original)
    assert.equal(run('Inspection only', project), 'UNVERIFIED')
    assert.equal(run('Repair optional strings', project), 'CORRECTED')
    assert.equal(run('Repair optional strings', project), 'REUSED')
    const settings = JSON.parse(await readFile(env.MINDMEM_AGENT_PROFILE, 'utf8'))
    settings.test += "\nassert clean(' y ') == 'y'"
    await writeFile(env.MINDMEM_AGENT_PROFILE, JSON.stringify(settings))
    assert.equal(run('Repair optional strings. Changed profile', project), 'REUSED')
    assert.equal(await readFile(join(project, 'subject.py'), 'utf8'), original)
    console.log('Passed missing receipt, correction, reuse and profile change in four CLI processes.')
  }
} finally {
  await rm(dir, { recursive: true, force: true })
}
