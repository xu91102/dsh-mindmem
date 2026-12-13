/** Bilingual intent hints for ranking. A hint cannot authorize an action or create a preference. */
const needs = [
  ['verification', /验证|测试|验收|回归|自检|\b(?:check|validate|verify|verification|tests?|regression)\b/iu, 'test verify 测试 验证'],
  ['build', /构建|编译|打包|\b(?:build|compile|package)\b/iu, 'build compile 构建 编译'],
  ['release', /上线|部署|发布|发版|\b(?:deploy|release|ship|rollout)\b/iu, 'release deploy 发布 部署'],
  ['review', /审查|评审|审阅|\b(?:review|audit)\b/iu, 'review 审查 评审'],
  ['documentation', /文档|说明书|\b(?:docs?|documentation|readme)\b/iu, 'docs README 文档'],
  ['diagnosis', /诊断|排查|报错|\b(?:debug|diagnose|troubleshoot)\b/iu, 'debug logs 排查 日志'],
] as const

/** An explicit opt-out affects only this request. */
export function optedOut(task: string) {
  // Only suppress recall if the user supplies a temporary replacement as the entire deliverable.
  const replacement = /(?:这次|本次|临时|仅此一次)[^。！？\n]{0,25}(?:改用|换成|改为)\s*\S+|\b(?:this (?:time|request|turn)|for now|just this once)\b.{0,30}\buse\s+(?:[^.!?\n]|\.(?=\S))+\binstead\b/iu
  const exclusive = /只(?:需|要)?(?:回(?:复)?|答|输出|给|提供)(?:这个|该)?(?:临时|替代|新)值|\b(?:state|return|give|output|print|reply with)\s+(?:only|just)\s+(?:the |that |this )?(?:new |temporary |replacement )?value\b/iu
  if (replacement.test(task) && exclusive.test(task)) return true
  if (/不(?:再)?(?:使用|用)(?:任何|以往|历史|之前的|项目)?记忆|\bwithout (?:using |consulting )?(?:any |saved |past |project )*memor(?:y|ies)\b/iu.test(task)) return true
  return /(?:不要|不准|不用|别|禁止|无需)(?:再)?(?:使用|用|参考|读取|调用|查阅|应用|检索)(?:任何|以往|历史|之前的|项目)?记忆|(?:忽略|禁用|停用)(?:所有|历史|项目)?记忆|\b(?:ignore|skip|disable|(?:do not|don't|never)\s+(?:use|read|consult|retrieve))\s+(?:any |the |past |project |saved |prior |my )*memor(?:y|ies)\b/iu.test(task)
}

/** Predict applicable conventions from the direct task, falling back to the last request for continuations. */
export function intent(task: string, context: string[] = []) {
  const match = (text: string) => needs.filter(([, pattern]) => pattern.test(text))
  let hints = match(task)
  if (!hints.length && /继续|接着|下一步|照做|\b(?:continue|go ahead|next step)\b/iu.test(task)) {
    hints = match(context.at(-1) ?? '')
  }
  const complex = hints.length !== 1 || /关联|分别|比较|以及|然后|之前|之后|以前|哪些|所有|依赖|通过|跨|两|多个|\b(?:both|and|before|after|through|across|compare|between|all|which|depends)\b/iu.test(task)
  const outcome = /结果|是否通过|成功了|失败了|跑过|执行过|通过了吗|\b(?:results?|outcomes?|succeeded|passed|failed|ran|executed|did|was|were)\b/iu.test(task)
  return {
    needs: hints.map(([name]) => name), complex, outcome,
    query: [task, ...hints.map(([, , terms]) => terms), ...context].join('\n'),
  }
}
