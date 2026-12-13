/** Exercise the built files across fresh CLI processes with a scripted, offline model. */
import { strict as assert } from 'node:assert'
import { spawnSync } from 'node:child_process'
import { copyFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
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
  const patch = join(dir, 'mindmem.patch.yml')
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
  console.log('Passed cross-session recall, acknowledgement and project isolation in four CLI processes.')
} finally {
  await rm(dir, { recursive: true, force: true })
}
