import { existsSync } from 'node:fs'

try {
  await import(existsSync(new URL('./hook.ts', import.meta.url)) ? './hook.ts' : './dist/hook.js')
} catch {
  console.error('mindmem: hook unavailable. Check the plugin installation and Node.js version.')
  process.exitCode = 1
}
