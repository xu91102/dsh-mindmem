/** Session records must use the same private class fields as the running DSH host. */
import { realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const entry = process.versions.electron && process.resourcesPath
  ? join(process.resourcesPath, 'app.asar', 'dsh', 'package.json')
  : realpathSync(process.argv[1])
const host = createRequire(entry)
const store = pathToFileURL(host.resolve('@deepseek-ai/dsh-session-store'))
const { appendPluginRecord } = await import(store.href)
if (typeof appendPluginRecord !== 'function') throw new Error('DSH session record API is unavailable')
export { appendPluginRecord }
