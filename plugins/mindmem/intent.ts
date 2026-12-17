import { declinesMemory, privateInput } from './privacy.ts'
import { sensitive } from './sensitive.ts'

/** A host may further restrict permission. Relevance and durability belong to the model. */
export function memoryAccess(text: string) {
  if (!text.trim() || optedOut(text) || sensitive(text) || privateInput(text)) return 'off'
  return declinesMemory(text) ? 'read' : 'learn'
}

/** An explicit opt-out affects only this request. */
export function optedOut(task: string) {
  if (/不(?:再)?(?:使用|用)(?:任何|以往|历史|之前的|项目)?记忆|\bwithout (?:using |consulting )?(?:any |saved |past |project )*memor(?:y|ies)\b/iu.test(task)) return true
  return /(?:不要|不准|不用|别|禁止|无需)(?:再)?(?:使用|用|参考|读取|调用|查阅|应用|检索)(?:任何|以往|历史|之前的|项目)?记忆|(?:忽略|禁用|停用)(?:所有|历史|项目)?记忆|\b(?:ignore|skip|disable|(?:do not|don't|never)\s+(?:use|read|consult|retrieve))\s+(?:any |the |past |project |saved |prior |my )*memor(?:y|ies)\b/iu.test(task)
}
