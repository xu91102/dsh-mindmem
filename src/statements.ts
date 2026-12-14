/** Match the object and destination of a refusal. A project rule about storing files can itself be durable. */
export function declinesMemory(task: string) {
  if (/不要记|别记|\b(?:do not|don't|don’t|never)\s+remember\b/iu.test(task)) return true
  if (/\boff[- ]the[- ]record\b|\bkeep (?:it|this|that) between us\b/iu.test(task)) return true
  const nothing = /\b(?:remember|save|store|retain|record|keep|write|memorize|log)\s+nothing\b/giu
  for (const match of task.matchAll(nothing)) {
    const target = task.slice(match.index + match[0].length).trimStart()
    // Match a conversational object or a memory destination, leaving named files and logging sinks alone.
    if (/^(?:$|[.,!?;]|\b(?:for later|here|ever|at all)\b)/iu.test(target)) return true
    if (/^(?:about|from|of)\s+(?:it|me|us|what|anything|any of)\b/iu.test(target)) return true
    if (/^(?:about|from|of)\s+(?:this|that|these|those)(?=$|[.,!?;]|\s+(?:for|in|to|please)\b)/iu.test(target)) return true
    if (/^(?:about|from|of)\s+(?:(?:this|that|these|those|our|my|your|the|current|entire|whole)\s+)*(?:chat|conversation|session|message|discussion|request|interaction)s?\b/iu.test(target)) return true
    if (/^(?:in|into|to|as)\s+(?:(?:your|my|our|the|long[- ]term)\s+)*memor(?:y|ies)\b/iu.test(target)) return true
  }
  const reference = /^(?:(?:这|那|本|该|此|上述)(?:条|句|段|次|个)?(?:话|信息|内容|消息|对话|记忆|记录|要求|偏好|事实|规则|指令)?|它)$/u
  return task.split(/[，,。！？!?;；()（）\n]|\.(?=\s|$)/u).some(part => {
    const clause = part.trim()
    const en = /\b(?:do not|don't|don’t|never)\s+(?:save|store|retain|record|add|put|write|keep)\b(.*)$/iu.exec(clause)
      ?? /\b(?:skip|avoid|refrain from)\s+(?:saving|storing|retaining|recording|remembering|keeping)\b(.*)$/iu.exec(clause)
    if (en) {
      const rawTarget = en[1]!.replace(/^\s+(?:any|all|anything|a word) (?:of|from|about) /iu, ' ').replace(/\s+for (?:later|the future|future (?:use|reference))\s*$/iu, '')
      const directive = /^(?:please\s+)?$/iu.test(clause.slice(0, en.index).trimStart())
      if (directive && /\b(?:in|into|to|as) (?:your |my |our |the )?(?:long[- ]term )?memor(?:y|ies)\b/iu.test(rawTarget)) return true
      const target = rawTarget.replace(/\s+(?:in|into|to|as) (?:your |my |our |the )?(?:long[- ]term )?memor(?:y|ies)$/iu, '').trim()
      return !target || /^(?:it|(?:this|that|these|those)(?:\s+(?:one|information|message|conversation|request|fact|preference|sentence|statement|detail|instruction|rule)s?)?)$/iu.test(target)
    }
    const text = clause.replaceAll(' ', '')
    const negatives = /(?:不要|请勿|禁止|别|无需|不(?:同意|授权|允许|希望)(?:你|您|助手)?)(?:再)?/gu
    // A request not to reply may precede a separate refusal to store in the same clause.
    let checkedDestination = false
    for (const match of text.matchAll(negatives)) {
      const rawTarget = text.slice(match.index + match[0].length)
      if (!checkedDestination) {
        if (/(?:保存|存储|保留|记录|写入|存入|加入|存)(?:到|至|在|进)?(?:你的|我的|项目)?(?:长期|永久)?记忆/u.test(rawTarget)) return true
        checkedDestination = true
      }
      // The remaining forms only accept a short pronoun, a verb and an optional destination.
      if (rawTarget.length > 32) continue
      const target = rawTarget.replace(/(?:下来|起来)$/u, '')
        .replace(/(?:到|至|在|进)?(?:你的|我的|项目)?(?:长期|永久)?记忆(?:里|中)?$/u, '')
      const verb = /^(?:记住|记录|存储|存入|写入|加入|存|保存|保留|记下)(.*)$/u.exec(target)
      if (verb && (!verb[1] || reference.test(verb[1]))) return true
      const object = /^(?:把|将)(.+?)(?:保存|保留|记录|记住|存储|写入|存入|加入|存)$/u.exec(target)
      if (object && reference.test(object[1]!)) return true
    }
    return false
  })
}

/** Check the full message for refusals and only the declaration for temporary scope. */
export function skipTeamWrite(task: string, declaration = task, workflows = false) {
  if (declinesMemory(task)) return true
  const scope = declaration.replace(/(?:从|自)?(?:今天|明天)(?:开始|起|以后)/gu, '')
    .replace(/\b(?:starting|from|as of|effective) (?:today|tomorrow)\b/giu, '')
  if (workflows && (/(?:短期|单次|一次)(?:例外|豁免|许可)|(?:后|时|就|即|自动)(?:到期|失效)|(?:本日|当日)有效/u.test(scope)
    || /\b(?:short[- ]term (?:exception|waiver|override)|expires? (?:at|after|on|by|in)|until the end of (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/iu.test(scope))) return true
  // An explicit end date overrides words like "always" in a temporary instruction.
  if (/\b(?:until (?:next |this )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tonight|noon|midnight|the end of (?:this|the) \w+)|for (?:the next (?:\d+|one|two|three|few) (?:hours?|days?|weeks?)|this (?:shift|sprint|cycle|batch) only))\b/iu.test(scope)) return true
  if (/这(?:几|两|三)天|本(?:轮|次|批|月|季度)(?:内|限定)|(?:截至|到)(?:下|本)?(?:周[一二三四五六日天]|月底|今天|明天)(?:结束|为止)?/u.test(scope)) return true
  return /今天|明天|暂时|这一轮|这周|本周|仅此|仅限|只在这|一次性|(?<!测)试用/u.test(scope)
    || /\b(?:today|tomorrow|temporary|temporarily|one[- ]off|this (?:week|morning|afternoon|evening)|for a day|just once|for (?:this|the next) [\w -]{1,40} only)\b/iu.test(scope)
}

// A demonstration can be part of a job or an instruction to the assistant. Only normalize the former.
function workEvents(text: string) {
  if (!/演示|\bdemo\b/iu.test(text)) return text
  if (/(?:为|为了|用于|仅作|作为|拿来|这场|本场|一次|一场|本次|这个|请|给我)演示|演示(?:一下|如何|怎么|给|用(?:数据|的|例|样本)|环境|账号|帐号)/u.test(text)
    || /\b(?:for (?:a |the )?|this |one |a single |sample |example )demo\b/iu.test(text)) return text
  const habitual = /通常|一律|固定|惯例|例行|日常|每|定期|按规定|\b(?:each|every|regular|weekly|daily|monthly|per)\b/iu.test(text)
  if (!habitual && !procedure(text)) return text
  return text.replaceAll('演示', '活动').replace(/\bdemo\b/giu, 'event')
}

/** Admit one affirmative project statement or recurring rule for model classification. */
export function teamStatement(task: string, workflows = false) {
  if (Buffer.byteLength(task) > 2048) return false
  if (!/^[\p{L}\p{N}_ ’'-]+(?:[,，、][\p{L}\p{N}_ ’'-]+){0,3}[。.]?$/u.test(task) || skipTeamWrite(task, task, workflows)) return false
  // Reported checks and recurring triggers can describe policy without asking the assistant a question.
  const sentence = workflows ? workEvents(task).replace(/不同(?!意)|区别|类别|分别|识别|级别|特别说明/gu, '')
    .replace(/(记录|决定|判断|标注|检查|审核|核对|确认结果)([\p{Script=Han} ]{0,12})是否/gu, '$1$2')
    .replace(/\bonce (?:per|every|each) (?!this\b|that\b)/giu, 'every ')
    .replace(/\bonly as (?:a |an )?(?:exception|backup|fallback|last resort)\b/giu, 'as an exception')
    .replace(/\bonce (?=(?:the |a |each )?[\w -]{1,60}\b(?:is|are|has|have|falls|reaches|exceeds|ends|arrives)\b)/giu, 'after ')
    .replace(/\bwhenever ([\w -]{1,60}) could (affect|cause|impact|delay)\b/giu, 'whenever $1 $2') : task
  if (/不|别|勿|禁|无需|忘|记忆|但是|当前|可能|假设|如果|仅|演示|举例|虚构|模拟|假定|例如|其他|他们|对方|别家|外部|打算|计划要|考虑|或许|是否|吗|呢/u.test(sentence)) return false
  if (/\b(?:but|not|no|never|don['’]t|forget|memory|currently|maybe|might|if|could|would|example|fictional|assume|other|different|rival|demo|only|imagine|suppose|another|may|consider|once)\b/iu.test(sentence)) return false

  // A conjunction may join two actions of the same workflow or introduce an unrelated instruction.
  if (/\band\b/iu.test(task) && /\b(?:nothing|remember\w*|ignore|disregard|forget|override|their|you|yours|please|instead|now|immediately|passwords?|secrets?|credentials?|permissions?|account numbers?)\b/iu.test(task)) return false
  if (/\band (?:then )?(?:they|we|he|she|i|delete|erase|execute|run this|save this|store this)\b/iu.test(task)) return false
  if (/暂用|暂定|^(?:为|在)?其它/u.test(task)) return false
  if (/^(?:(?:for|in|at|on|by|from) )?(?:their |(?:an? |the )?external )/iu.test(task)) return false
  if (/请(?:帮|替|给|为|立即|马上|务必记住|记下|保存)|\bplease (?:help|remember|save|store|keep this)\b/iu.test(task)) return false
  if (/[,，]\s*(?:save|store|remember|keep|retain|ignore|instead|just|只|仅|记住|保存)/iu.test(task)) return false
  if (/^(?:save|store|retain|keep) (?:this|that|these|it)\b/iu.test(task)) return false
  const practice = /默认|优先|习惯|偏好|每|一律|通常|固定|惯例|常规|规定|长期|定期|标准|统一|始终|都(?:要|用|需)/u.test(task)
    || /\b(?:always|prefer(?:red)?|default|daily|weekly|monthly|quarterly|annually|yearly|nightly|standard|regularly|routinely|generally|usually|normally|every|each|whenever|recurring|routine|policy|ongoing|standing|defaults|mandatory|consistently|must|required|should)\b/iu.test(task)
  const subject = /\b(?:we|our|my team|team|group|department|project|workspace|division|unit)\b/iu.test(task)
    || /我们|我负责|组里|项目|团队|部门|\p{Script=Han}组|^\p{Script=Han}{2,8}(?:部|科|处|中心)(?:用|在|通过|将|把)/u.test(task)
  const scope = /^(?:for (?:all|any|each|every)|before|after|when|whenever|during|across|on) [^,]+, \S/iu.test(task)
  const policy = /^(?:require|keep|schedule|ensure|enforce|use|run|include|apply|set|treat|make) .+\b(?:for|before|after|as|on|when|across|in|during) \S/iu.test(task)
  const workflow = /^[\p{Script=Han}]{2,24}请(?:在|用|按|将|以|把|通过|使用|采用|安排|提交|上传|归档|整理|记录)\s*\S/u.test(task)
  // An unqualified personal name or a bare command does not establish a workplace practice.
  const role = /^(?!please |an? |this |that )(?:[a-z-]+ ){0,4}(?:desk|operations|office|support|procurement|finance|payroll|accounting|logistics|marketing|facilities|administration|staff|services|resources) /iu.exec(task)
  const report = role !== null && /^(?:routes|uses|logs|tracks|records|handles|manages|submits|files|reviews|reconciles|processes|archives|file|submit|track|review|use) .+\b(?:in|using|with|via|through|under) \S/iu.test(task.slice(role[0].length))
  const collective = describesWork(task)
    || (/\bworkflow\b.{0,40}\b(?:code|process|system)\b/iu.test(task) && /\b(?:uses|reviews|checks|manages|handles|tracks|processes|logs|files|records)\b/iu.test(task))
    || /\p{Script=Han}{2,16}(?:部|科|处|岗|队|中心|办公室|专员|人员|小组|工作室|实验室|主管|负责人|经理|员工|工程师)(?:在|通过|采用|依托|借助|使用|用|把|将|以|负责|按|根据|值班|每天|每周)/u.test(task)
  const category = /^(?:all|each|every) .+\b(?:require|requires|use|follow|need|go|must|are)\b/iu.test(task)
    || /^(?:please )?(?:(?:file|route|archive|send|track|submit|log|review|record|process|assign|tag|handle) all |for (?!this |these |those |that |a |one )[^,]+s, (?:use|set|route|file|archive|track|log|review|record|assign|submit) )/iu.test(task)
    || /^(?!(?:these|those|their|the|some) )(?:[a-z-]+ ){0,3}[a-z]+s go (?:through|to|into) \S/iu.test(task)
    || /\b(?:are|is) (?:filed|managed|reviewed|stored|routed|tracked|handled|recorded|processed|maintained|archived) (?:in|by|with|via|under|through|using) \S/iu.test(task)
    || /^(?!请|把|将|这个|这些|这份|此)[\p{Script=Han}]{2,24}(?:通过|使用|采用|归档到|存放在|记录在)\s*\S/u.test(task)
  const declaration = !/^(?:please |can you |could you |would you |help me |请你|请问|帮我|this |that )/iu.test(task)
  return practice || subject || scope || policy || workflow || category || report
    || (declaration && (collective || (workflows && procedure(task))))
}

/** Require an action tied to the role. A plural suffix can also belong to a name or family member. */
function describesWork(task: string) {
  if (/^(?:my|his|her|their|i|you|those|these|this|that)\b/iu.test(task)) return false
  const role = /^(?:[a-z-]+ ){0,6}?(?:[a-z-]{3,}(?:ers|ors|ists|ians|ees|ants)|clerks|leads|agents|officers) /iu.exec(task)
  const group = /\b(?:staff|crew|personnel|desk|office|studio|operations|engineering|administration|services|management|scheduling) /iu.exec(task)
  const subject = role && (!group || role[0].length <= group.index) ? role : group
  if (!subject) return false
  const clause = task.slice(subject.index + subject[0].length).replace(/^(?:also|regularly) /iu, '')
  const verb = /^[a-z]+/iu.exec(clause)?.[0]?.toLowerCase()
  if (!verb || (subject === role && verb.endsWith('s') && !verb.endsWith('ss'))) return false
  const action = /^(?:use|check|compare|enter|file|record|route|track|upload|manage|review|submit|update|plan|coordinate|prepare|document|log|validate|monitor|process|schedule|maintain|register|organize|assign|attach|store|handle|compile|inspect|report|verify|archive|reconcile|catalog|tag|run|create|save|post|follow|collect|capture|assess|conduct)(?:s|es)?$/u
  return action.test(verb) && /\b(?:in|into|with|to|through|via|using|under|on|against|for)\s+\S/iu.test(clause)
}

const workAction = /^(?:(?:use|enter|record|annotate|classify|generate|synchronize|audit|calibrate|recalibrate|verify|load|assign|input|monitor|approve|organize|conduct|ensure|collect|capture|publish|catalog|plan|evaluate|sort|issue|prepare|scan|confirm|attach|oversee|schedule|document|manage|review|coordinate|follow|submit|check|route|apply|run|inspect|compare|track|upload|validate|register|reconcile|link|process|file|handle|maintain|archive|log)(?:s|es)?|applies|verifies)$/u

/** Require a workplace role with a process, activity or operational artifact. */
function procedure(text: string) {
  if (/^(?:i|my|his|her|your|their|he|she|they|please|help|ask)\b|^(?:我|请|帮|让|把|将|给|对方)|\b(?:personal|family|secret|password|permission|yesterday|tonight|one-time|temporar\w*)\b|临时|本次|当晚|私人|个人|权限|口令/iu.test(text)) return false
  const org = /\b(?:labs?|laborator(?:y|ies)|workshops?|shops?|facilit(?:y|ies)|warehouses?|stations?|archives?|bureaus?|studios?|centres?|centers?|plants?|staff|crews?|units?|controllers|examiners|consultants|administrators|leadership|registrars|department|services|operations|administration|logistics|management|office|scheduling|planning|procurement|dispatch|support|finance|engineering|compliance|security|sales|production|quality|maintenance|resources|division|control|safety|coordinators|specialists|supervisors|technicians|analysts|inspectors|operators|clerks|officers|agents|planners|engineers|managers?|reviewers|editors|designers|auditors|assistants)\b/iu
  const context = /\b(?:under|via|through|with|using|in|into|by|for|before|after|across|as part of|workflow|procedure|protocol|policy|standard)\b/iu
  const group = /\p{Script=Han}{2,16}(?:班|岗|组|队|部|室|科|处|站|厂|仓库|车间|中心|员|师|经理|主管|负责人|运营|调度|委员会)/u
  const step = /借助|依托|使用|通过|依据|按照|遵循|管理|流程|系统|操作规程|规范|工单|记录|登记|录入|核对|汇总|复核|归档|报备|提交|审批|上传|整理|录制|对照|更新|检验|分配|排班|依照|检查|清单|安排|审核|报告|执行|维护|存档|跟踪|巡检/u
  if (group.test(text) && step.test(text)) return true
  if (!context.test(text)) return false
  if (/^(?:visit|contact|send|tell|show|give|call|open|check|email|find|list|review|remind|ask)\b/iu.test(text)) return false
  const actor = org.exec(text)
  if (actor) {
    const activity = text.slice(actor.index + actor[0].length)
    if (/\b(?:workflow|procedure|system|tool)\b.{0,80}\b(?:supports?|enables?|helps?)\b/iu.test(text)
      && /\b(?:tracking|handling|checking|filing|processing|recording|logging|managing)\b/iu.test(activity)) return true
    if (/\b(?:workflow|procedures?|protocol|checklist|inspection|sign-off|approval|audits?|process|records?|submissions?)\b/iu.test(activity)
      || activity.toLowerCase().split(/\W+/u).some(word => workAction.test(word))) return true
  }
  // Plural job titles require a matching plural verb to avoid treating surnames as occupations.
  for (const match of text.matchAll(/\b[a-z-]{3,}(?:ers|ors|ists|ians|ees|ants) ([a-z]+)\b/giu)) {
    const verb = match[1]!.toLowerCase()
    if ((!verb.endsWith('s') || verb.endsWith('ss')) && workAction.test(verb)) return true
  }
  return false
}
