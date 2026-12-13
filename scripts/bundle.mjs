/** Preserve the DSH package version when the executable is copied outside node_modules. */
import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const llm = fileURLToPath(import.meta.resolve('@deepseek-ai/dsh-llm'))
const manifest = new URL('../package.json', import.meta.resolve('@deepseek-ai/dsh-llm'))

export async function bundle(entryPoints, outdir) {
  return build({
    absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
    entryPoints, outdir,
    platform: 'node', target: 'node22', format: 'esm', bundle: true,
    outExtension: { '.js': '.mjs' },
    plugins: [{
      name: 'dsh-llm-version',
      setup(builder) {
        builder.onResolve({ filter: /^@deepseek-ai\/dsh-session-store$/ }, () => ({
          path: fileURLToPath(new URL('./host-store.mjs', import.meta.url)),
        }))
        builder.onLoad({ filter: /index\.js$/ }, async ({ path }) => {
          if (path !== llm) return
          // This runtime lookup would resolve against the user's profile after bundling.
          const source = await readFile(path, 'utf8')
          const lookup = 'createRequire(import.meta.url)("../package.json")'
          if (!source.includes(lookup)) throw new Error('Review the installed DSH LLM version lookup')
          const { version } = JSON.parse(await readFile(manifest, 'utf8'))
          return { contents: source.replace(lookup, JSON.stringify({ version })) }
        })
      },
    }],
  })
}
