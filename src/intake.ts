import type { Config } from './index.ts'
import { declinesMemory } from '../plugins/mindmem/privacy.ts'
export { privateInput, declinesMemory } from '../plugins/mindmem/privacy.ts'

/** Permission to propose a write. Only the model classifies meaning and duration. */
export function writeIntent(
  task: string,
  config: Pick<Config, 'autoExtract'>,
) {
  return { mayWrite: config.autoExtract !== false && !!task.trim() && !declinesMemory(task) }
}
