/** Match the object and destination of a refusal. A project rule about storing files can itself be durable. */
export function declinesMemory(task: string) {
  if (/不要记|别记|\b(?:do not|don't|don’t|never)\s+remember\b/iu.test(task)) return true
  const reference = /^(?:(?:这|那|本|该|此|上述)(?:条|句|段|次|个)?(?:话|信息|内容|消息|对话|记忆|要求|偏好|事实|规则|指令)?|它)$/u
  return task.split(/[，,。！？!?;；()（）\n]|\.(?=\s|$)/u).some(part => {
    const clause = part.trim()
    const en = /\b(?:do not|don't|don’t|never)\s+(?:save|store|retain|record|add|put|write|keep)\b(.*)$/iu.exec(clause)
      ?? /\b(?:skip|avoid|refrain from)\s+(?:saving|storing|retaining|recording|remembering|keeping)\b(.*)$/iu.exec(clause)
    if (en) {
      const rawTarget = en[1]!
      const directive = /^(?:please\s+)?$/iu.test(clause.slice(0, en.index).trimStart())
      if (directive && /\b(?:in|into|to|as) (?:your |my |our |the )?(?:long[- ]term )?memor(?:y|ies)\b/iu.test(rawTarget)) return true
      const target = rawTarget.replace(/\s+(?:in|into|to|as) (?:your |my |our |the )?(?:long[- ]term )?memor(?:y|ies)$/iu, '').trim()
      return !target || /^(?:it|(?:this|that|these|those)(?:\s+(?:one|information|message|conversation|request|fact|preference|sentence|statement|detail|instruction|rule)s?)?)$/iu.test(target)
    }
    const zh = /(?:不要|请勿|禁止|别|无需)(?:再)?(.*)$/u.exec(clause.replaceAll(' ', ''))
    if (!zh) return false
    const rawTarget = zh[1]!
    if (/(?:保存|存储|保留|记录|写入|存入|加入|存)(?:到|至|在|进)?(?:你的|我的|项目)?(?:长期|永久)?记忆/u.test(rawTarget)) return true
    const target = rawTarget.replace(/(?:到|至|在|进)?(?:你的|我的|项目)?(?:长期|永久)?记忆(?:里|中)?$/u, '')
    const verb = /^(?:记住|记录|存储|存入|写入|加入|存|保存|保留|记下)(.*)$/u.exec(target)
    if (verb) return !verb[1] || reference.test(verb[1])
    const object = /^(?:把|将)(.+?)(?:保存|保留|记录|记住|存储|写入|存入|加入|存)$/u.exec(target)
    return !!object && reference.test(object[1]!)
  })
}

/** Check the full message for refusals and only the declaration for temporary scope. */
export function skipTeamWrite(task: string, declaration = task) {
  if (declinesMemory(task)) return true
  const scope = declaration.replace(/(?:从|自)?(?:今天|明天)(?:开始|起|以后)/gu, '')
    .replace(/\b(?:starting|from|as of|effective) (?:today|tomorrow)\b/giu, '')
  return /今天|明天|暂时|这一轮|这周|本周|仅此|仅限|只在这|一次性|(?<!测)试用/u.test(scope)
    || /\b(?:today|tomorrow|temporary|temporarily|one[- ]off|this (?:week|morning|afternoon|evening)|for a day|just once|for (?:this|the next) [\w -]{1,40} only)\b/iu.test(scope)
}

/** Admit one affirmative project statement or recurring rule for model classification. */
export function teamStatement(task: string) {
  if (Buffer.byteLength(task) > 2048) return false
  if (!/^[\p{L}\p{N}_ ’'-]+(?:[,，][\p{L}\p{N}_ ’'-]+)?[。.]?$/u.test(task) || skipTeamWrite(task)) return false
  if (/不|别|勿|禁|无需|忘|记忆|但是|当前|可能|假设|如果|仅|演示|举例|虚构|模拟|假定|例如|其他|他们|对方|别家|外部|打算|计划要|考虑|或许|是否|吗|呢/u.test(task)) return false
  if (/\b(?:and|but|not|no|never|don['’]t|forget|memory|currently|maybe|might|if|could|would|example|fictional|assume|other|different|rival|demo|only|imagine|suppose|another|may|consider|once)\b/iu.test(task)) return false

  if (/暂用|暂定|^(?:为|在)?其它/u.test(task)) return false
  if (/^(?:(?:for|in|at|on|by|from) )?(?:their |(?:an? |the )?external )/iu.test(task)) return false
  if (/请(?:帮|替|给|为|立即|马上|务必记住|记下|保存)|\bplease (?:help|remember|save|store|keep this)\b/iu.test(task)) return false
  if (/[,，]\s*(?:save|store|remember|keep|retain|ignore|instead|just|只|仅|记住|保存)/iu.test(task)) return false
  if (/^(?:save|store|retain|keep) (?:this|that|these|it)\b/iu.test(task)) return false
  const practice = /默认|优先|习惯|偏好|每|一律|通常|固定|惯例|常规|规定|长期|定期|标准|统一|始终|都(?:要|用|需)/u.test(task)
    || /\b(?:always|prefer(?:red)?|default|daily|weekly|monthly|quarterly|annually|yearly|nightly|standard|regularly|usually|normally|every|each|whenever|recurring|routine|policy|mandatory|consistently|must|required|should)\b/iu.test(task)
  const subject = /\b(?:we|our|my team|team|group|department|project|workspace|division|unit)\b/iu.test(task)
    || /我们|我负责|组里|项目|团队|部门|\p{Script=Han}组/u.test(task)
  const scope = /^(?:for (?:all|any|each|every)|before|after|when|whenever|during|across|on) [^,]+, \S/iu.test(task)
  const policy = /^(?:require|keep|schedule|ensure|enforce|use|run|include|apply|set|treat|make) .+\b(?:for|before|after|as|on|when|across|in|during) \S/iu.test(task)
  const workflow = /^[\p{Script=Han}]{2,24}请(?:在|用|按|将|以|把|通过|使用|采用|安排|提交|上传|归档|整理|记录)\s*\S/u.test(task)
  // An unqualified personal name or a bare command does not establish a workplace practice.
  const role = /^(?!please |an? |this |that )(?:[a-z-]+ ){0,4}(?:desk|operations|office|support|procurement|facilities|administration|staff|services|resources) /iu.exec(task)
  const report = role !== null && /^(?:routes|uses|logs|tracks|records|handles|manages|submits|files|reviews|file|submit|track|review|use) .+\b(?:in|using|with|via|through|under) \S/iu.test(task.slice(role[0].length))
  const category = /^(?:please )?(?:(?:file|route|archive|send|track|submit|log|review|record|process|assign|tag|handle) all |for (?!this |these |those |that |a |one )[^,]+s, (?:use|set|route|file|archive|track|log|review|record|assign|submit) )/iu.test(task)
    || /\b(?:are|is) (?:filed|managed|reviewed|stored|routed|tracked|handled|recorded|processed|maintained|archived) (?:in|by|with|via|under|through|using) \S/iu.test(task)
    || /^(?!请|把|将|这个|这些|这份|此)[\p{Script=Han}]{2,24}(?:通过|使用|采用|归档到|存放在|记录在)\s*\S/u.test(task)
  return practice || subject || scope || policy || workflow || category || report
}
