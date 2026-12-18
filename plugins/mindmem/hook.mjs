import { existsSync } from 'node:fs'

await import(existsSync(new URL('./hook.ts', import.meta.url)) ? './hook.ts' : './dist/hook.js')
