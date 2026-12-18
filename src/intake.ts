import type { Config } from './config.ts'
import { memoryAccess } from '../plugins/mindmem/intent.ts'
export { privateInput, declinesMemory } from '../plugins/mindmem/privacy.ts'

/** Permission to propose a write. Only the model classifies meaning and duration. */
export function writeIntent(
  task: string,
  config: Pick<Config, 'autoExtract'>,
) {
  return { mayWrite: config.autoExtract !== false && memoryAccess(task) === 'learn' }
}
