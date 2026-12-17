/** Build a portable local profile with no dependency on a Harness source checkout. */
import { bundle } from './bundle.mjs'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const outdir = join(root, 'dist')
await mkdir(outdir, { recursive: true })
await copyFile(join(root, 'plugins/mindmem/assets/icon.png'), join(outdir, 'icon.png'))
await copyFile(join(root, 'LICENSE'), join(outdir, 'LICENSE'))
await copyFile(join(root, 'LICENSES/DeepSeek-MIT.txt'), join(outdir, 'DeepSeek-MIT.txt'))
await bundle({ checker: 'src/checker.ts', mindmem: 'src/index.ts', sqlite: '@deepseek-ai/dsh-storage-sqlite' }, outdir)
const runtime = dirname(fileURLToPath(import.meta.resolve('onnxruntime-web')))
for (const file of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
  await copyFile(join(runtime, file), join(outdir, file))
}
await copyFile(join(root, 'src/mindmem.patch.yml'), join(outdir, 'mindmem.patch.yml'))
console.log('Built dist/mindmem.patch.yml')

const runner = join(outdir, 'runner')
await mkdir(runner, { recursive: true })
for (const name of ['isolate.py', 'check.py', 'observe.py', 'context.py']) {
  await copyFile(join(root, 'plugins/mindmem/runner', name), join(runner, name))
}
const base = await readFile(join(outdir, 'mindmem.patch.yml'), 'utf8')
await writeFile(join(outdir, 'mindmem.repair.patch.yml'), base.trimEnd() + `
        postTurnLessons: true
        preflightLessons: true
        directLessonLimit: 12
        verifiedPatchTools: [mindmem_check]
        learnPatchFailures: true
        reviewPatchRetention: true
        calibratePatches: true
        synthesizeRepairs: true
    - id: mindmem-checker
      name: './checker.mjs'
      config:
        profile: !!js process.env.MINDMEM_AGENT_PROFILE || ''
`)
