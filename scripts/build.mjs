/** Build a portable local profile with no dependency on a Harness source checkout. */
import { bundle } from './bundle.mjs'
import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const outdir = join(root, 'dist')
await mkdir(outdir, { recursive: true })
await copyFile(join(root, 'plugins/mindmem/assets/icon.png'), join(outdir, 'icon.png'))
await copyFile(join(root, 'LICENSE'), join(outdir, 'LICENSE'))
await copyFile(join(root, 'LICENSES/DeepSeek-MIT.txt'), join(outdir, 'DeepSeek-MIT.txt'))
await bundle({ mindmem: 'src/index.ts', sqlite: '@deepseek-ai/dsh-storage-sqlite' }, outdir)
const runtime = dirname(fileURLToPath(import.meta.resolve('onnxruntime-web')))
for (const file of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
  await copyFile(join(runtime, file), join(outdir, file))
}
await copyFile(join(root, 'src/mindmem.patch.yml'), join(outdir, 'mindmem.patch.yml'))
console.log('Built dist/mindmem.patch.yml')
