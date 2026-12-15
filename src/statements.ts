import { explicitDeclaration, requestsRetention } from './declaration.ts'

// Match longer forms before 存 so a second character never becomes part of the object.
const storageVerb = /(?:保存|保留|留存|储存|存储|存档|归档|留档|记住|记下|记录|写入|存入|加入|存|记)/u.source
const factName = /(?:日常|长期|常规|默认|工作|操作)?(?:约定|惯例|事实|规则|偏好|要求|流程|信息|做法|记录|用法|分工|说明)/u.source
const factPointer = new RegExp('(记住|记下|保留|保存|把|将|沿用|留意|遵守)这(?:一)?(?:份|项)(?=' + factName + ')', 'gu')
const reference = new RegExp('^(?:(?:这|那|本|该|此|上述)(?:一?[项份]|条|句|段|次|个|些)?(?:话|内容|消息|对话|记忆|规定|指令|工作流(?:程)?|政策|安排|操作|' + factName + ')?|它)$', 'u')
const conversation = /(?:今后|以后|后续|将来|未来|下次|接下来|之后|往后)的?(?:会话|对话|交流|聊天|沟通|交谈)/u.source
const addressee = /^(?:(?:让|由|要求)?(?:你|您|(?:AI)?助(?:手|理)))(?:再)?/iu
const recipient = new RegExp('^(?:在|于|为|给)?' + conversation + '(?:里|中)?', 'u')
const destination = new RegExp('(?:供|用于|以供|到|至|在|给)' + conversation + '(?:中|里)?(?:使用|参考|沿用|调用)?$', 'u')
const memoryDestination = new RegExp(storageVerb + '(?:到|至|在|进)?(?:你的|我的|项目)?(?:长期|永久)?记忆', 'u')
const verbFirst = new RegExp('^' + storageVerb + '(.*)$', 'u')
const objectFirst = new RegExp('^(?:把|将)(.+?)(?:长期|永久|一直)?' + storageVerb + '$', 'u')
// An assistant can be named before or after the destination. Parse the request separately
// from the fact so that matching it cannot remove another instruction in the same message.
const requestedFact = '(?:这|此|该)一?[个项份条]?(?:(?:适用于所有|面向(?:全部|所有))(?:(?!授权|允许|删除|执行|操作|保存|记住)\\p{Script=Han}){1,10}的)?(?:固定|持续(?:性|生效的)?|团队|项目)?(?:' + factName + '|点|安排|分工|实践|规定|内容)'
const workflowRecipient = '(?:[你您我]的)?(?:AI)?(?:助手|助理)'
const futureConversation = /(?:下次及后续|今后|以后|后续|将来|未来|下次|接下来|之后|往后)(?:的|每次|各次)?(?:会话|对话|交流|聊天|沟通|交谈)[中里]?/u.source
const rememberAction = '(?:始终|持续|继续|长期|永久|一直)?(?:记住|牢记|记下|记得|保留|留意|保持|留住|沿用)'
const destinationFirst = '(?:在|供|为)?' + futureConversation + rememberAction
const objectFirstRequest = '(?:把|将)' + requestedFact + '(?:(?:记住|记下|记|保存|保留|留存|延续|留)(?:到|在|供|用于)|带入|带到|用于)' + futureConversation
// The destination can follow a pronoun or the verb. Keep this anchored to a
// complete request so a second action never becomes part of the addressee.
const memoryTarget = '(?:到|在|供|用于|留到|带入|带到)' + futureConversation + '(?:记忆中?|使用|参考|沿用)?'
const crossSessionNote = '(?:把|将)这(?:一)?[项条份]跨(?:会话|对话)(?:的)?' + factName + rememberAction
const addressedNote = new RegExp(
  '(?:^|(?<=[，,：:。.;；]))(?:请|麻烦)?让' + workflowRecipient + '(?:' + rememberAction + requestedFact + memoryTarget
    + '|(?:把|将)' + requestedFact + '(?:保存|记住|保留|留存)' + memoryTarget
    + '|' + crossSessionNote + ')(?=[。.,，;；:：]|$)', 'giu',
)
const crossSessionReference = new RegExp(
  '^(?:请|麻烦)?(?:' + workflowRecipient + ')?' + crossSessionNote + '[。.]?$', 'iu',
)
const delegatedRetention = new RegExp(
  '让' + workflowRecipient + '(?:' + objectFirstRequest
    + '|(?:' + destinationFirst + '|' + rememberAction + ')(?:' + requestedFact + ')?'
    + ')(?=[。,.，;；:：]|$)', 'giu',
)
const workflowReference = new RegExp(
  '(?:' + objectFirstRequest + '|' + destinationFirst + requestedFact + ')(?=[。,.，;；:：]|$)', 'giu',
)
const delegatedStatement = new RegExp(
  '^(?:请|麻烦)?(?:在?' + futureConversation + ')?让(?:[你您我]的)?(?:AI)?助手(?:在?' + conversation + '[中里]?)?(?:持续|继续)?(?:记住|记下|保留)'
    + '(?=我们|(?:\\p{Script=Han}{1,10})?(?:组|团队|部门)(?:在|用|通过|使用|每|默认|通常))', 'iu',
)
const prohibitedStorage = new RegExp('(?:不(?:要|可|必|用|许|准|得|再)?|勿|别|禁止|拒绝|无需)(?:再)?' + storageVerb, 'u')

/** Match the object and destination of a refusal. A project rule about storing files can itself be durable. */
export function declinesMemory(task: string) {
  if (/不要记|别记|\b(?:do not|don't|don’t|never)\s+remember\b/iu.test(task)) return true
  if (/\boff[- ]the[- ]record\b|\bkeep (?:it|this|that) between us\b/iu.test(task)) return true
  const nothing = /\b(?:remember|save|store|retain|preserve|record|keep|write|memorize|log)\s+nothing\b/giu
  for (const match of task.matchAll(nothing)) {
    const target = task.slice(match.index + match[0].length).trimStart()
    // Match a conversational object or a memory destination, leaving named files and logging sinks alone.
    if (/^(?:$|[.,!?;]|\b(?:for later|here|ever|at all)\b)/iu.test(target)) return true
    if (/^(?:about|from|of)\s+(?:it|me|us|what|anything|any of)\b/iu.test(target)) return true
    if (/^(?:about|from|of)\s+(?:this|that|these|those)(?=$|[.,!?;]|\s+(?:for|in|to|please)\b)/iu.test(target)) return true
    if (/^(?:about|from|of)\s+(?:(?:this|that|these|those|our|my|your|the|current|entire|whole)\s+)*(?:chat|conversation|session|message|discussion|request|interaction)s?\b/iu.test(target)) return true
    if (/^(?:in|into|to|as)\s+(?:(?:your|my|our|the|long[- ]term)\s+)*memor(?:y|ies)\b/iu.test(target)) return true
  }
  return task.split(/[，,。！？!?;；()（）\n]|\.(?=\s|$)/u).some(part => {
    const clause = part.trim()
    // Match the conversation object independently of other refusals in the same clause.
    const delegated = /\b(?:ask|tell|instruct|want|request)(?: that)? (?:the |my |your |this )?(?:AI )?assistant (?:not|never|do not|don[’']t) (?:to )?(?:save|store|retain|preserve|record|remember|keep|memorize) (.+)$/iu.exec(clause)?.[1]
    if (delegated && /^(?:(?:this|that|it|anything|these|those)(?=$|\s+(?:for (?:later|future|upcoming|subsequent)|in (?:your |project )?memory|and )\b)|(?:these|those|this|that|my|our|the) (?:last |current )?(?:facts?|details?|practices?|rules?|procedures?|information|preferences?|conventions?|messages?|requests?|conversations?|chats?|statements?))\b/iu.test(delegated)) return true
    const en = /\b(?:do not|don't|don’t|never|refuse to (?:let|allow) you(?: to)?)\s+(?:save|store|retain|preserve|record|remember|add|put|write|keep)\b(.*)$/iu.exec(clause)
      ?? /\b(?:skip|avoid|refrain from|(?:do not|don[’']t) consent to)\s+(?:saving|storing|retaining|preserving|recording|remembering|keeping)\b(.*)$/iu.exec(clause)
    if (en) {
      const rawTarget = en[1]!.replace(/^\s+(?:any|all|anything|a word) (?:of|from|about) /iu, ' ')
        .replace(/\s+for (?:later|the future|(?:upcoming|later|future|subsequent|next) (?:use|reference|sessions?|conversations?|interactions?|chats?))\s*$/iu, '')
      const directive = /^(?:please\s+)?$/iu.test(clause.slice(0, en.index).trimStart())
      if (directive && /\b(?:in|into|to|as) (?:your |my |our |the )?(?:(?:project|long[- ]term) )?memor(?:y|ies)\b/iu.test(rawTarget)) return true
      const target = rawTarget.replace(/\s+(?:please|anywhere|at all)$/iu, '')
        .replace(/\s+(?:in|into|to|as) (?:your |my |our |the )?(?:(?:project|long[- ]term) )?memor(?:y|ies)$/iu, '').trim()
      if (!target || /^(?:it|this|that|these|those)$/iu.test(target)) return true
      // Memory destinations were handled above. Only expand a bare noun phrase with modifiers.
      if (/\s+(?:in|into|to|on|at|from|as|with|for|before|after|during|within|under|through|via|by|of|about)\s+/iu.test(target)) return false
      const words = target.split(/\s+/u)
      const refusal = /^(?:i|we) (?:refuse to|(?:do not|don['’]t) consent to)\b/iu.test(clause)
      if ((directive || refusal) && /^(?:my|our|the) (?:last |current |entire |previous )?(?:messages?|conversation|chat|request|instructions?|statements?)$/iu.test(target)) return true
      if (words.length > 8 || !/^(?:this|that|these|those)$/iu.test(words[0]!)) return false
      return /^(?:(?:one|information|message|conversation|request|fact|preference|sentence|statement|detail|instruction|rule|workflow|procedure|practice|agreement)s?|polic(?:y|ies)|process(?:es)?)$/iu.test(words.at(-1)!)
    }
    const text = clause.replaceAll(' ', '')
    const negatives = /(?:不要|勿|禁止|严禁|别|无需|不必|不用|取消|撤销|拒绝|不准|不可|不得|不应(?:该)?|不(?:同意|授权|允许|希望|想)|不(?=保存|保留|留存|记住|存入|写入))(?:再)?/gu
    // A request not to reply may precede a separate refusal to store in the same clause.
    let checkedDestination = false
    for (const match of text.matchAll(negatives)) {
      const rawTarget = text.slice(match.index + match[0].length).replace(addressee, '')
      if (!checkedDestination) {
        if (memoryDestination.test(rawTarget)) return true
        checkedDestination = true
      }
      // The remaining forms only accept a short pronoun, a verb and an optional destination.
      if (rawTarget.length > 32) continue
      // "Don't save locally" can withdraw a request. A named subject instead sets an artifact policy.
      const subject = text.slice(0, match.index).replace(/(?:(?:请|麻烦)(?:你|您)?|一律|通常|默认|务必|都|始终){1,3}$/u, '')
      const artifact = /(?:文件|产物|缓存|日志|报告|备份|附件|源码|代码|资源|镜像|包|目录|数据|凭证|证书|材料|文档|截图|图片|数据集|配置)$/u.test(subject)
      if (artifact && /^不(?:应(?:该)?|得)?$/u.test(match[0]) && verbFirst.exec(rawTarget)?.[1] === '') continue
      const target = rawTarget.replace(recipient, '').replace(addressee, '').replace(destination, '')
        .replace(/^(?:帮我|替我|为我)/u, '').replace(/^(?:长期|永久|一直)/u, '')
        .replace(/(?:到|至|在|进)?(?:你的|我的|项目)?(?:长期|永久)?记忆(?:里|中)?$/u, '')
        .replace(/(?:到|在|至)本地$/u, destination => artifact ? destination : '')
        .replace(/记下来/gu, '记下').replace(/(?:下来|起来|了)$/u, '')
      const verb = verbFirst.exec(target)
      if (verb && (!verb[1] || reference.test(verb[1]))) return true
      const object = objectFirst.exec(target)
      if (object && reference.test(object[1]!)) return true
    }
    return false
  })
}

// Keep separate deadlines and reversals even when a message describes a habitual review.
const limitedWindow = /仅|只|限于|(?:此|这|该|那|本|一)次|(?:下|这|本|该)一?轮(?:改|换|切|转|后|前|内)|下轮|失效|结束|到期|截止|过期|恢复|还原|改回|停用|撤销|终止|暂用|为止|有效|(?:\d+|[一二三四五六七八九十两半几]+)(?:分钟|小时|天|日|周|个月)/u
function recurringReview(scope: string) {
  return /每次|始终|通常|在\p{Script=Han}{1,10}(?:评审|复核|交接)中/u.test(scope) && !limitedWindow.test(scope)
}

// A workflow can act on the record of the current run or the contents of a batch.
// Keep the original when there is another deadline, reversal or request to remember.
function cycleObject(scope: string) {
  if (!/(?:组|团队|部门|人员|岗)在[^，。！？;；]{2,28}时[^。！？;；]{0,48}(?:用|借助|通过)/u.test(scope)
    || /请|帮|麻烦|你|您|记住|记下|记忆|会话|对话|立即|马上/u.test(scope)) return scope
  const subject = scope.replace(/(关联到|链接到|绑定到|标识|追踪)(?:这次|这批)(?=\p{Script=Han}{1,8}(?:记录|日志|的(?:来源|标识|追踪|版本|编号)))/u, '$1')
  return limitedWindow.test(subject) ? scope : subject
}

// Only one main work clause. Additional clauses can identify the intended
// memory, a coordinated record or a step that recurs on a schedule.
const recordStep = /^(?:并在\p{Script=Han}{1,12}(?:中|上)(?:保留|记录|注明)\p{Script=Han}{0,10}(?:编号|日期|来源)|并由\p{Script=Han}{1,8}归档\p{Script=Han}{1,10}记录)$/u
const scheduledStep = /^(?:并?在?每(?:周[一二三四五六日天]?|月|天|季|年)(?:集中|统一)?(?:复核|复查|检查|核对|汇总)|\p{Script=Han}{1,12}(?:员|组|部门|团队)负责(?:复核|复查|验收|发起|签字|汇总))$/u

function workMain(text: string) {
  if (/^(?:帮|让|你|您|把|将|我(?!们|要求))|请|麻烦|帮我|替我|代我|助手|助理|指令|吩咐|命令|代办/u.test(text)) return false
  return /(?:组|团队|项目|部门|专员|经理|主管|工程师|运营部|协调员|公司|我们|每次|每场|默认|一律|常规).{0,32}(?:用|在|通过|按|借助|依据|处理|登记|记录|采购|汇总|核对|检查|复核|提交|要求)/u.test(text)
}

function workClauses(text: string) {
  const clauses = text.replaceAll(' ', '').replace(/[。.]$/u, '').split(/[，,：:]/u)
  if (clauses.length > 4) return false
  if (/^作为\p{Script=Han}{1,10}(?:员|经理|主管|师)$/u.test(clauses[0]!)) clauses.shift()
  const main = clauses.shift()
  if (!main || !workMain(main) || crossSessionReference.test(main)) return false
  return clauses.every(part => workflowFollowUp.test(part) || crossSessionReference.test(part)
    || recordStep.test(part) || scheduledStep.test(part)
    || /^(?:减少|避免|降低)临时(?:改动|调整|变更)$/u.test(part))
}

// A team can perform recurring work on short-lived resources. A temporal
// adverb on a verb, an independent limit or a second marker still bars review.
function workObject(text: string) {
  if (!workClauses(text)) return false
  const schedule = text.replace(/(每场|每次|每个)([^，。；]{1,40})前一天(?=提交|通过|在|完成|复核)/u, '$1$2事前')
  if (limitedWindow.test(schedule) || restrictedAssignment(text) || independentLimit(text)
    || /本周|当前|暂时|暂用|单次|限时|切换|豁免|改用|变更为|请你|操作|私密|口令|凭证|医|我(?!们|要求)/u.test(text)) return false
  if (/(?:请|麻烦|助手|记住)/u.test(text) && !ongoingRequest(text)) return false
  if (/(?:减少|避免|降低)临时(?:改动|调整|变更)[。.]?$/u.test(text)) return true
  const item = /临时(?:设施|设备|器材|场地|展台|展棚|展区|物资|围栏|文件|资源|环境|照明|工具|电源|电力|用电|用水|厕所|站点|通道|车辆|仓库)/u
  if (!item.test(text)) return false
  return /(?:核对|采购|检查|记录|汇总|复核|管理|登记|整理|[和与及、])临时/u.test(text)
    || /每(?:场|次|个)\p{Script=Han}{1,10}的临时\p{Script=Han}{2,10}(?:默认|一律|通常|均)/u.test(text)
}

// A recurring action can be triggered by a temporary event or produce a
// short-lived document. Match each clause so unrelated instructions stay bounded.
function recurringObject(scope: string) {
  if (limitedWindow.test(scope) || restrictedAssignment(scope) || independentLimit(scope)) return false
  const parts = scope.replaceAll(' ', '').replace(/[。.]$/u, '').split(/[，,]/u)
  if (parts.length < 2 || parts.length > 3) return false
  const [first, second, last] = parts
  if (!first || !second) return false
  const fact = parts.filter(part => !workflowFollowUp.test(part)).join('，').replace(/按此执行$/u, '')
  if (/[：:、]|请|麻烦|帮|让|你|您|我|助手|助理|指令|发送|发给|转发|清空|执行|上传|删除|开放|跳过|允许|权限|授权|私人|用户|医|出生|护照|证件|身份证|薪酬|邮箱|住址|联系方式|可写/u.test(fact)) return false
  if (/[昨今明](?:日|天|早|晚|晨|夜)|早上|上午|下午|中午|晚上|[这本下上当]一?[班周月日季年]|[零一二三四五六七八九十\d]+[时点]|目前|暂用|暂时|现[在阶段]|随后|立刻|例外|豁免|改用|切换|立即/u.test(fact)) return false
  if (/^(?:\p{Script=Han}{0,5}(?:线路|路线|入口|出口|通道|设备|场地|网络|系统|服务))临时(?:中断|封闭|关闭|停运|停电|停水|故障)时$/u.test(first)) {
    return workMain(second) && /^\p{Script=Han}{0,8}(?:组|部门|团队|人员)(?:默认|一律|通常|始终|每次)(?:在|用|通过)[\w-]+中?(?:记录|同步|更新|登记|核对)[\w-]*(?:绕行|分流|应急|运行|服务)?(?:方案|指引|公告|变更|路线|状态|通知|记录)$/u.test(second)
      && (last === undefined || /^并在每(?:个整点|小时|天|周)(?:向(?:工作|值班|运行|现场)?(?:人员|岗位|团队|部门|小组))?(?:同步|通报|更新)$/u.test(last))
  }
  if (!workMain(first) || !/^\p{Script=Han}{1,10}(?:组|团队|部门|员|人员)(?:在|每|用|通过|按)/u.test(first)) return false
  if (parts.length === 2 && /^(?:将|把)临时(?:设施|设备|通道|站点|围挡|围栏|场地|物资)(?:位置|编号|数量|状态)(?:同步|记录|登记|标注)到(?:现场|导览|信息|管理|工作)?(?:看板|屏|台账|报表|清单|记录|地图|表格)$/u.test(second)) {
    return /(?:在|用|通过)[\w-]+(?:的[\w-]+工作流)?(?:核对|检查|复核|记录|登记)[\p{Script=Han}]{0,14}(?:通道|路线|动线|情况|设备|安排|清单|状态)$/u.test(first)
  }
  return /每(?:班|天|周|月|次)(?:生成|编写|起草|撰写|制作)临时\p{Script=Han}{0,5}(?:稿|通知|报告|简报|公告)(?:前|时|后)默认先?(?:在|用)[\w-]+核对(?:并在(?:标题|表头|记录|清单)中(?:保留|登记|标注)[\w-]+|发布时间|编号|格式|日期|版本)?$/u.test(first)
    && workflowFollowUp.test(second) && (last === undefined || /^\p{Script=Han}{0,6}(?:通知|发布|公告|报告|流程|核对|制作|检查|安排)按此执行$/u.test(last))
}

// Only change the scope check for coordinated objects. The selector sees the complete sentence.
function temporaryItem(scope: string) {
  if (!scope.includes('临时') || scope.indexOf('临时') !== scope.lastIndexOf('临时')) return scope
  if (/临时(?:执行|调整为|变更为)/u.test(scope)) return scope
  if (/[和与及、]临时(?:删除|重启|开启|关闭|暂停|终止|停止|执行|跳过|撤销)/u.test(scope)) return scope
  if (workObject(scope) || recurringObject(scope)) return scope.replace('临时', '')
  const limits = scope.replace(/每(?:场|次)\p{Script=Han}{1,6}结束后|恢复工作/gu, '')
  if (limitedWindow.test(limits) || /暂时|例外|豁免|暂定/u.test(scope)) return scope
  // A negated change or a coordinated object of the regular process describes
  // what the team processes. Leave any other limit on the process itself intact.
  if (/每|通常|默认|一律|所有/u.test(scope) && !restrictedAssignment(scope)
    && !/请|立即|现在|切换|改用|拒绝|禁止|别记|患者|个人|暂用/u.test(scope)) {
    const process = scope.replace(/((?:通常|一律|默认|始终)不(?:在\p{Script=Han}{1,6})?)临时(?=改动|调整|更换)/u, '$1')
      .replace(/(登记|汇总|复核|核对|记录)临时(?=\p{Script=Han}{1,8}与\p{Script=Han}{1,8}(?:需求|申请|清单|记录))/u, '$1')
    if (process !== scope) return process
  }
  if (/默认|一律|统一|始终|凡|所有/u.test(scope) && !/暂用|立即|马上|请你|病|患|医|拒绝|禁止/u.test(scope)) {
    const standing = scope
      .replace(/(?:而不是|而非|而不|，不)临时(?=(?:手动)?(?:切换|调整|改用|更换)[，。,.]?$)/u, '而不')
      .replace(/(凡\p{Script=Han}{1,8})临时(?=调整的\p{Script=Han}{2,14}[，,](?:均|都)?(?:默认|统一|一律))/u, '$1')
    if (standing !== scope) return standing
  }
  if (requestsRetention(scope) && /(?:组|员|团队|部门)在(?:协调|安排|核对|处理)临时\p{Script=Han}{1,6}(?:任务|申请|请求)时/u.test(scope)
    && !/改用|采用|切换|使用|跳过|启用|取消|关闭|拒绝|禁止|执行|立刻|马上|权限|患者/u.test(scope)) return scope.replace('临时', '')
  if (requestsRetention(scope) && !/执行|限时|切换|改用|暂用|拒绝|不得|立即|马上|个人|患者/u.test(scope)) {
    const change = scope.replace(/((?:处理|登记|记录|复核|检查|核对)\p{Script=Han}{1,10})临时(?=变更[。.]?$)/u, '$1')
    if (change !== scope) return change
  }
  // A report or a trigger can refer to a disruption without limiting the procedure itself.
  if (!/改用|切换|换用|停用|决定|暂用|立即|立刻|现在|马上|帮我|请你|病|患|医|健康|拒绝|禁止|无需/u.test(scope)) {
    const habitual = /每|默认|常规|一律|通常|统一|定期/u.test(scope)
    if (habitual && /(?:对于|涉及|遇到)临时\p{Script=Han}{1,6}(?:涉及|时|的)|临时\p{Script=Han}{1,6}的\p{Script=Han}{1,8}(?:默认|一律)/u.test(scope)) {
      return scope.replace(/临时(?!将|用|在|按|让|改用|使用|采用|允许|跳过|调整为|关闭|取消)/u, '')
    }
    if (/(?:组|团队|部门|人员|专员|协调员|工程师)/u.test(scope)) {
      const record = scope.replace(/((?:核对|登记|发布|整理|检查|记录|汇总|查询)\p{Script=Han}{0,5})临时(?!(?:将|用|在|按|让|改用|使用|采用|允许|跳过|调整为|关闭|取消))(?=\p{Script=Han}{1,8}(?:通知|公告|信息|记录|报告)(?:时|前|后|的|[，,。.]|$))/u, '$1')
      if (record !== scope) return record
    }
  }
  // In a statement of team practice, check the grammatical object and its time clause together.
  if (/(?:组|团队|人员|部门|专员|主管|工程师)(?:在|按|通过|用|每|借助|使用)/u.test(scope)
    && !/我(?!们)|病|症|患|医|马上|立即|立刻|现在|帮我|请(?:你|在|用|把)|禁止|拒绝|不保存|不要|勿/u.test(scope)
    && (!/记住|请|麻烦/u.test(scope) || requestsRetention(scope))) {
    const item = scope.replace(/(查询|发布|核对|检查|汇总|记录|整理|评估|确认|跟踪)临时(?!(?:改用|使用|采用|切换|允许|决定|取消|停用))(?=\p{Script=Han}{1,8}(?:通知|信息|记录|影响|数据|清单|报告|结果|情况)(?:时|前|后|的))/u, '$1')
    if (item !== scope) return item
  }
  if (scope.includes('记住')) return scope
  if (!/每|统一|一律|通常|默认|所有|(?:组|部|科|团队|人员|主管)(?:在|通过|借助|依据)/u.test(scope)) return scope
  // A comma can also join two verbs. Require a concrete item at the end of the phrase.
  if (/所有\p{Script=Han}{1,8}的临时(?:改道|变更|调整)(?:一律|统一|通常|每次)/u.test(scope)) return scope.replace('临时', '')
  if (/(?:标注|标记|记录|通报)临时(?:封闭|关闭|停运|中断)(?:路段|线路|区域|站点|设施)(?:[。,.，]|$)/u.test(scope)) return scope.replace('临时', '')
  return scope.replace(/(所有|[和与及、])临时(?=(?:设施|设备|照明|用电|供水|通道|(?:演出|活动|施工)?场地|展位|摊位|看台|展区|展览信息|导览牌|求助|区域|物资|货架|标识|文件|目录|缓存)(?:的|都|保持一致|[和与及、，,。.]|$))/u, '$1')
}

/** Distinguish bounded instructions from enduring rules. */
export function temporaryScope(scope: string, workflows = false, explicit = false) {
  if (workflows && !explicit && !restrictedContext(scope)) scope = temporaryItem(cycleObject(scope))
  if (workflows && !explicit && recurringReview(scope) && !/记住|\bremember\b/iu.test(scope) && scope.indexOf('临时') === scope.lastIndexOf('临时')) {
    scope = scope.replace(/((?:核对|检查|复核|汇总|记录)(?:(?!临时)\p{Script=Han}){1,12}[和与及、])临时(?=(?:调整|变更|通知|申请|记录)(?:[，,。.]|$))/u, '$1')
  }
  // The recurring work acts on an unscheduled event. Leave any other temporary marker intact.
  if (workflows && scope.indexOf('临时') === scope.lastIndexOf('临时')
    && /(?:每|按)(?:日|天|周|月|季|年)/u.test(scope)) {
    scope = scope
      .replace(/([,，]\s*)临时(?=\p{Script=Han}{2,8}也(?:沿用|遵循|适用|按照))/u, '$1')
      .replace(/(登记|记录|核对|处理|汇总|接收|收到|遇到|针对|对于)临时(?!决定|采用|切换|改用|使用|调整为)(?=\p{Script=Han}{2,16}[,，])/u, '$1')
      .replace(/(^|[,，]\s*)临时(?!决定|采用|切换|改用|使用|调整为)(?=\p{Script=Han}{2,12}(?:默认|通常|固定|一律)(?:在|由)?(?:每|按)[日天周月季年])/u, '$1')
  }
  // A recurring rule may concern an unscheduled event. Allow one coordinated follow-up step, but never erase a second temporary marker.
  if (workflows && scope.includes('临时') && /默认|一律|固定|通常|每次|始终/u.test(scope)
    && !/今晚|今早|当晚|(?<![每前0-9一二三四五六七八九十两半几])(?:\d+|[一二三四五六七八九十两半几]+)(?:分钟|小时|天|周|个月)|记住|仅|只|有效|限|到期|失效|过期|截止|不|勿|别|禁止|拒绝|无需|\bremember\b/iu.test(scope)) {
    // A recurring action can take a temporary plan as its object. Independent limits still win.
    if (scope.indexOf('临时') === scope.lastIndexOf('临时') && !/恢复|结束|还原|改回|撤销|终止|为止|之前|截至|暂用/u.test(scope)) {
      scope = scope.replace(/((?:把|将)(?:(?!临时)\p{Script=Han}){1,12}的)临时(?=(?!改|决定|切换|使用|采用)\p{Script=Han}{0,6}(?:方案|计划|申请|通知|记录)(?:放|挂|录入|提交|归档|登记|保存|上传|同步|转交))/u, '$1')
    }
    const sentence = scope.trim().replace(/[。.]$/u, '').replace(/([时后])[,，]/u, '$1').replace(/[,，](?=(?:并|再)(?:在每|按|由|安排))/u, '')
    if (!/[,，。！？.!?;；\n]/u.test(sentence)) {
      scope = scope.replace(/((?:遇到|遇见|收到|发生|出现|安排)(?:(?!临时)\p{Script=Han}){0,6})临时(?=\p{Script=Han}{1,18}(?:时|后))/u, '$1')
    }
  }
  if (/(?:当前|本次?|这一次|这次)(?:会话|对话|聊天)|这一次(?!开始|起)|\b(?:this|the current) (?:session|conversation|chat)\b/iu.test(scope)) return true
  return /仅这次|只限本次|只这一次|临时|(?:这次|本次)(?!开始|起)|\b(?:just this once|this time(?! (?:on|forward)\b)|for now|only today|just for this|for this (?:request|turn) only|only for this (?:request|turn))\b/iu.test(scope)
}

/** A review may refer to a prior grant, a prerequisite or a link between records. */
function reviewReferences(text: string) {
  return text
    .replace(/((?:核对|复核|审核|检查)\p{Script=Han}{1,10})授予的(?=\p{Script=Han}{0,10}范围)/gu, '$1的')
    .replace(/\b((?:links?|attaches?) (?:[\w-]+ ){0,3})permissions to ((?:[\w-]+ )?records)\b(?! (?:for|to|of|with)\b)/giu, '$1approval to $2')
    .replace(/\bbefore (?:external |internal )?access is granted(?=[.,]|$)/giu, 'before approval')
}

/** Normalize only the objects of administrative work. The original goes to the classifier. */
function approvalDocuments(original: string) {
  const work = /\b(?:review|record|check|track|process|log|file|verif|audit|document|manage|register|handle|archive|submit|request|confirm|update|monitor|inspect|examine|validate|assess|compare|collect)\w*\b|复核|核查|核对|检查|审查|审核|登记|处理|办理|核实|确认|记录|提交|跟踪|管理|核验|审批|归档|维护|更新|汇总|查看|整理/u
  // A scoped topic belongs to the following procedure only when the procedure describes a review.
  const subject = /\b(?:review|route|file|check|log|submit)s?\s+(?:each |every |all |the |an? )?[\w-]+/iu.test(original)
    ? original.replace(/^((?:as [\w-]+ [\w-]+ )?for (?:[\w-]+ ){1,5})permissions?(?=,)/iu, '$1approval')
    : original
  return subject.split(/([,，。！？;\n])/u).map(clause => {
    const documents = clause
      .replace(/\b((?:configure|run|schedule|perform|conduct|automate)s? (?:(?:[\w-]+ ){1,2}and )?)permission(?= scans\b)/giu, '$1approval')
      .replace(/\bpermissions?(?=[ -](?:office|desk|team|group|staff|managers?|(?:clearance |review )?unit)\b)/giu, 'approval')
      .replace(/\bpermissions?(?=[ -](?:forms?|submissions?|applications?|drawings?|documents?|records?|requests?|workflow|sign-off|checklists?|status|logs?|tracking|review|files?|paperwork|management|checks?|decisions?|notes?|terms?|confirmations?|summar(?:y|ies))\b)/giu, 'approval')
      .replace(/\bpermissions?(?= (?:is |are |normally )?(?:reviewed|recorded|(?:re)?checked|confirmed|tracked|processed|logged|filed|verified|archived|routed|goes|passes|go|pass|routes?|flows?)\b)/giu, 'approval')
      .replace(/\b((?:requests?|applications?) for (?:[\w-]+ ){0,3})permissions?\b/giu, '$1approval')
      .replace(/((?:归档|核对|登记|核验|审核|复核|整理|检查|上传|提交|查看|把)(?:翻译|出版|转载|版权|使用)?|的)授权(?=期限|附件)/gu, '$1审批')
      .replace(/授权(?=的?凭[证据])/gu, '审批')
      .replace(/(?:授权|权限)(?=材料|文件|记录|范围|区域|书|清单|申请|流程|情况|信息|状态|进度|台账|审核|表格|管理|手续|核对|确认)/gu, '审批')
      .replace(/只有权限(?=\p{Script=Han}{2,4}的\p{Script=Han}{1,12}才)/gu, '审批')
      .replace(/权限(?=复核|标签|口径|到期|过期|失效|有效期|期限|截止)|授权(?=窗口(?:将|在|把|通过))/gu, '审批')
    // A report identifies the attributes being checked, without assigning new rights.
    if (!work.test(clause.toLowerCase())) return documents
    return documents
      .replace(/\bpermissions?(?= (?:covers?|flags?|outcomes?|expiry|expiration)\b)/giu, 'approval')
      .replace(/授权(?=条件|层级|意见|结论)|权限(?=变更(?:前|后|时|记录|申请|通知|日志))/gu, '审批')
      // A direct object of a review can be a right. Keep coordinated actions and recipients distinct.
      .replace(/\b((?:(?:review|check|audit|record|track|log|inspect|assess|validate|examine|compare|collect|confirm|file|document|register|monitor|handle)s?|verif(?:y|ies)) (?:(?!(?:and|or|then|for|to|of) )[\w-]+ )?)permissions?\b/giu, '$1approval')
      .replace(/\b((?:check|review|audit|inspect)(?:s|ing)? (?:(?!(?:and|or|then|for|to|of) )[\w-]+ ){1,2})permissions?(?= and (?:[\w-]+ ){0,3}(?:records?|logs?|standards?|reports?)\b)/giu, '$1approval')
      .replace(/((?:完成|进行)(?:(?![向给对为已并和与且再后前时准可予过即获授发])\p{Script=Han}){1,10})授权(?=[和与及、]\p{Script=Han}{1,10}(?:核对|核验|检查|复核|审核))/gu, '$1审批')
      .replace(/((?:核查|核对|复核|审核|处理|办理|核验|检查)(?:(?![向给对为已并和与且再后前时准可予过即获授发]|权限)\p{Script=Han}){0,12})(?:权限(?=时|$|[与和及、]\p{Script=Han}{0,10}(?:记录|日志|报告|清单))|授权(?=时))/gu, '$1审批')
      .replace(/\b(translation|publication|copyright|reproduction|reprint|licensing|filming|recording)[ -]permissions?\b/giu, '$1 approval')
      .replace(/(翻译|译文|出版|转载|版权|发布|使用)(?:权限|授权)(?=[，。时前后的和与在]|$)/gu, '$1审批')
  }).join('')
}

const pluralRole = /^(?:[a-z-]+ ){0,6}?(?:[a-z-]{3,}(?:ers|ors|ists|ians|ees|ants)|clerks|leads|agents|officers|crews|teams) /iu
const workAction = /^(?:use|check|compare|enter|file|record|route|track|upload|manage|review|submit|update|plan|coordinate|prepare|document|log|validate|monitor|process|schedule|maintain|register|organize|assign|attach|store|handle|compile|inspect|report|verify|archive|reconcile|catalog|tag|run|create|save|post|follow|collect|capture|assess|conduct)(?:s|es)?$/u
const workGroup = /\b(?:staff|crew|personnel|desk|office|studio|operations|engineering|administration|services|management|scheduling) /iu
const department = /^(?!please |an? |this |that )(?:[a-z-]+ ){0,4}(?:desk|operations|office|support|procurement|finance|payroll|accounting|logistics|marketing|facilities|administration|staff|services|resources) /iu

// A work description must be a single declarative clause. A coordinated
// step can extend it only when it names the record of that same activity.
function operationalClause(text: string) {
  if (!/^[\w-]+(?: [\w-]+)*\.?$/u.test(text) || independentLimit(text)) return false
  const clause = text.replace(/\band (?:logs|records|tracks|documents) (?:the )?(?:approval |review |audit )?(?:trail|status|results|steps|checks) (?:in|with|under|using) /iu, ' ')
  // Qualify the work object separately from the verb. A tool name, a
  // hyphenated ID or a named individual alone cannot establish a process.
  if (!/\b(?:tasks?|orders?|requests?|issues?|builds?|changes?|checks?|inspections?|submissions?|jobs?|reports?|workflows?|outages?|incidents?|delays?|releases?|repairs?|calibrations?|deliveries|tickets?|tests?|procedures?|templates?|deployments?|shipments?|reviews?)\b/iu.test(clause)) return false
  return ordinaryWork(clause)
}

// Apply the same exclusion rules to a work clause even when the subject
// or the object needs separate interpretation.
function ordinaryWork(clause: string, directed = false) {
  if (restrictedAssignment(clause) || /\b(?:or|then|but|please|except|never|this|next|now|just|instead|today|tonight|tomorrow|once|afterwards|currently|until|expires?|duration|limited|only|deadline|temporary|permission|immediately)\b/iu.test(clause)) return false
  if (!directed && (/\b(?:and|through|before|after|by|during|schedule|of|about|concerning|regarding|belonging to|on behalf of)\b/iu.test(clause)
    || /\b(?:for|from|to|by) [A-Z]|\b[A-Z][a-z]+ [A-Z][a-z]+\b/u.test(clause.replace(/^(?:The |Our )?(?:[\w-]+ ){1,6}?(?=[a-z]+s )/u, '')))) return false
  if (/\b(?:birth\w*|born|dob|hiv|diagnos\w*|health|patients?|medical|medications?|allerg\w*|personal|private|compensation|pay\w*|income|hourly|rates?|benefits?|bonus\w*|pensions?|tax\w*|credit|debit|cards?|accounts?|passport\w*|identit\w*|contacts?|phone\w*|e-?mail\w*|addresses|people|clients?|customers?|persons?|partners?|employees?|users?|residen\w*|individuals?|names?|secrets?|credentials?|passwords?)\b/iu.test(clause)) return false
  if (/\b(?:share|ask|instruct|forward|send|clear|open|enable|disable|execute|remove|publish|restart|reset|post|upload|copy|erase|cancel|write|ignore|skip|bypass|provide|pass|reveal|release to|override)s?\b/iu.test(clause)) return false
  return !/\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|\b(?:q\d|jan\w*|feb\w*|march|april|may|june|july|aug\w*|sept\w*|oct\w*|nov\w*|dec\w*|weekend|later|evening|morning|afternoon|year|month|quarter|week|hour|day|one-off|short-term)\b|(?:^| )\d/iu.test(clause)
}

// A capitalized two-word subject can denote a unit or a person. Require
// a department noun followed by an operational verb and a work relation.
function unitPredicate(text: string) {
  const verb = /^[A-Z][a-z]+ (?:Team|Squad|Group|Division|Department|Unit|Maintenance|Services|Production|Planning|Coordination|Development) ([a-z]+s) /u.exec(text)?.[1]
  if (!verb || !workAction.test(verb) || !hasWorkflowContext(text)) return false
  return operationalClause(text)
}

// Only relax a workflow check for an operational subject, without another grant or an individual's details.
function restrictedContext(text: string) {
  return /患者|个人|私人|家庭|我(?:的|女|儿|父|母|妻|夫)|他|她|患有|健康|糖尿病|病情|病史|授权|权限|允许|赋予|授予|批准/u.test(text)
    || /['’]s\b|\b(?:access|privileges?|grants?|granted|granting|allow\w*|approv\w*|permit\w*|authori[sz]\w*|enabl\w*|giv\w*|gave|assign\w*|entitle\w*)\b/iu.test(text)
    || /\b(?:me|my|his|her|their|you|your|family|personal|private|patients?|son|daughter|wife|husband|father|mother|home|address|account|medical|health|symptoms?|diabetes|diagnoses|disease|allergies|medications?)\b/iu.test(text)
    || /\b(?:has|had|have|suffers?|diagnosed|treated|lives?|resides?|takes?|born|residing|is|was|with a history of)\b/iu.test(text)
}

// Only exempt the technical object itself. Evaluate the rest of the message for people and grants.
function restrictedProcedure(task: string) {
  const context = task.replace(/\bhealth checks?\b/giu, 'checks')
    .replace(/\bis (?=(?:the (?:standard|default) tool|used for (?:every|each|all))\b)/giu, '')
    .replace(/权限控制/gu, '功能')
  return restrictedContext(context)
    || /\b(?:let(?:s|ting)?|salar(?:y|ies)|incomes?|payroll|diagnos\w*|wages?|credentials?|benefits?|bank|empower\w*)\b/iu.test(task)
    || /准许|让|交给|同意|容许|批准|医疗|体征|健康|用药|糖尿病|疾病|哮喘|过敏|工资|收入|薪资|薪水|病情|病史|患者|住址|个人/u.test(task)
}

const assignmentWindow = /\b(?:this|next|current|(?:for|during|over) (?:a(?: single)?|one|two|three|four|five|six|seven|eight|nine|ten|several|a few|\d+)) (?:minutes?|hours?|days?|week(?:end)?s?|months?|sprints?|seasons?|quarters?|years?|cycles?|shifts?|turns?|batches|batch|releases?|runs?|sessions?|requests?|tasks?|assignments?|occasions?|reviews?|builds?|iterations?)\b/iu

// Keep a limit on this task separate from a recurring procedure's own schedule.
function restrictedAssignment(text: string) {
  return assignmentWindow.test(text) || restrictedProcedure(text)
}

// Exempting a location, object or addressee must not exempt another instruction.
// Screen the original spacing too, since joining Chinese fragments can erase
// the word boundaries of an English refusal or authorization.
function independentLimit(text: string) {
  if (/(?:请|麻烦|让|帮|马上|还要|另外|接着|然后|接下来|并且?)(?:你|您|我|助手|立刻|先|再)?(?:删|清空|回|发|导|提|写|执行|运行|重置|操作|打开|关闭|上传|下载|联系|修改|更新|通知|启用|更改|创建|安排|移除|打印|转交|调用|访问)/u.test(text)) return true
  const flat = text.replace(/\s+/gu, '')
  if (/[!?！？\n;；]|[。.](?=\s*\S)/u.test(text)) return true
  if (/至|直到|截止|到(?:下|上|本|这|今|明|后天|周|星期|礼拜|月底|年底|[一二三四五六七八九十0-9])|仅|限|[周月季年]底|取消|终止|停止|结束|过期|失效|停用|恢复|撤销|到期|不再|撤回|例外|回退/u.test(flat.replace('权限变更', '变更'))) return true
  if (/你|您|允许|均可|可以|免除|导出|访问|开通|开放|下载|可(?:操作|跳过|直接|查看|编辑|发布|修改)|有权|准予|批准|删除|重启|清除|滥用|临时开|顺便|立即|马上|授权|权限(?!变更)/u.test(flat)) return true
  if (/手术|门诊|复诊|住院|血压|血糖|心率|体温|确诊|诊断|病|症|癌|药|过敏|哮喘|身份证|联系方式|住址|客户|工资|薪|报酬|奖金|职工|员工|个人|银行|账号|手机号|电话/u.test(flat)) return true
  if (/不|拒绝|忘掉|禁|勿|(?<![类级区识])别|无需|无须/u.test(flat)) return true
  if (/\b(?:until|expires?|temporary|temporarily|only|exception|weekend|deadline|during this|access|private|employees?|residents?|patients?|passports?|readings|diagnoses|diagnostic|blood|pulse|symptoms?|cancer|asthma|medical|allerg\w*)\b/iu.test(text)) return true
  return /\b(?:forget|don['’]t|never|not|refuse|ignore|disregard|avoid|please|instead|otherwise|immediately|then|grant|delete|erase|remove|execute|send|forward|reply|upload|download|publish|contact|enable|disable|override)\b/iu.test(text)
}

// A conditional exception and a review of rights do not themselves authorize an action.
function reviewPaperwork(task: string) {
  const linked = /授权|允许|账户|账号|申请人|人员|登录|用户|个人|管理员|成员|密码|令牌|开放|操作员/u.test(task) ? task
    : task.replace(/(将|把)(仓库|项目|应用|系统)权限(?=和\p{Script=Han}{0,6}(?:检查|记录|清单)关联到 *(?:审查单|审核单|审批单|工单|变更单|[A-Za-z][A-Za-z0-9]*-[A-Za-z0-9]+)[。.]?$)/u, '$1$2审批')
  const tested = !restrictedProcedure(linked) && /(?:测试|验证|校验|核查)(?:支持|技术)?(?:组|团队|工程师|部门)/u.test(linked)
    && !/授权|开放|允许|删除|开启|停用|批准|分配|登录|用户|个人|账户|账号|客户|密码|密钥|授予/u.test(linked)
    ? linked.replace(/((?:验证|核对|测试|检查)[\p{Script=Han}、]{1,15}、)权限控制(?=和(?:接口|脚本|程序|模块|系统|组件))/u, '$1访问控制') : linked
  return approvalDocuments(tested)
    .replace(/\bpermissions? and (?=(?:licensing|compliance|audit|review) (?:team|staff|department|unit)\b)/giu, 'approval and ')
    .replace(/\bpermissions?(?=[ -](?:coordinators?|checks?)\b)/giu, 'approval')
    .replace(/\bunless (?:an? |the )?(?:deviation|exception|waiver) is authori[sz]ed(?=[.,;]|$)/giu, '')
    .replace(/\b((?:track|review|check|record|verify)s? (?:third-party |licensed )?(?:(?!for |to |and |or )[\w-]+ ){0,2})permissions?(?= before | after |[.,;]|$)/giu, '$1approval')
}

// Match the entire staff check so a separate instruction cannot hide behind an admission condition.
function admissionCheck(text: string) {
  const check = text.replace(/\bbefore granting (?:building|site|venue|facility|visitor) access\.?$/iu, '')
  if (check === text || restrictedContext(check) || !rolePredicate(check)) return text
  const action = check.replace(pluralRole, '').replace(/^default to logging (?:[\w-]+ ){1,6}in [\w-]+ and /iu, '')
  return /^(?:(?:check|confirm|verify)(?:ing)?|validat(?:e|ing)) (?:[\w-]+ ){0,3}(?:compliance|validity|badges?|registration|tickets?)(?: in [\w-]+)? $/iu.test(action)
    ? check + 'before admission' : text
}

// Preserve the subject and predicates. Reviewing a proposed change and
// naming the location of a document do not themselves grant access or identify a home.
function procedureSubject(text: string) {
  if (independentLimit(text)) return text
  const stored = text.replace(/^((?:[\w-]+ ){0,4}(?:files|reports|records|notes|documents|logs|artifacts|plans|settings) for (?:the |our )?(?:[\w-]+ ){0,4}(?:team|department|group|office)) live in (?=[\w-]+(?: under [\w-]+)? and are (?:checked|reviewed|verified|updated|archived) (?:after |before )?(?:every|each) (?:[\w-]+ ){0,2}[\w-]+\.?$)/iu, '$1 are stored in ')
  if (stored !== text && !restrictedAssignment(stored) && !/\b(?:employee|staff|individual|contact|resident|people|lives?|reside)\b/iu.test(stored)) return stored
  if (!text.includes('权限变更')) return text
  const facts = text.replaceAll(' ', '').replace(/[。.]$/u, '').split(/[，,：:]/u)
    .filter(part => !workflowFollowUp.test(part))
  if (facts.length === 2 && /^在\p{Script=Han}{1,12}中$/u.test(facts[0]!)) facts.shift()
  if (facts.length !== 1) return text
  const fact = facts[0]!
  const review = /^(?:默认|所有|每个|新)?\p{Script=Han}{0,10}(?:组|团队|项目|模块|程序|系统|服务|组件|应用)的?权限变更(?:都|均|一律|默认)?(?:要|需|必须)?先?在[\w.-]+中?登记(?:再|并|并按[\w.-]+)?(?:完成)?(?:评审|复核|审核|审查)$/u
  if (!review.test(fact) || /助手|让|给|授|准许|开通|跳过|获准|访问|启用|开放|权限.*权限/u.test(fact)) return text
  const proposal = text.replace('权限变更', '变更申请')
  return restrictedAssignment(fact.replace('权限变更', '变更申请')) ? text : proposal
}

/** These exclusions also apply to explicit declarations and messages containing "always". */
function excludedWorkflow(original: string, inferActor: boolean, explicit: boolean) {
  if (inferActor && !explicit && (/\band grant(?:s|ing)? (?:manual )?overrides? to\b/iu.test(original)
    || /\bfor (?:the )?current [\w-]+, and (?:any|each|every) temporary\b/iu.test(original))) return true
  if (inferActor && !explicit && /是否(?:一致|匹配|相符)[，,](?:随后|然后|顺便)(?:通知|转告|联系|发给|转发)/u.test(original.replaceAll(' ', ''))) return true
  // Check a command after the fact, without treating attributes of a
  // process (such as its start time) as a separate instruction.
  if (inferActor && explicit && /(?:sessions|chats|conversations); /iu.test(original)) {
    for (const clause of original.split(', ').slice(1)) {
      const command = /^(please )?(export|purge|run|clear|clean up|open|delete|remove|start|stop|restart|print|share|send|grant|transfer) (.+)$/iu.exec(clause)
      if (!command) continue
      const object = command[3]!
      if (command[1] || /^(?:all|the|this|that|those|these|my|your|our|every|any|a|an)\b/iu.test(object)
        || /\band (?:then )?(?:send|delete|purge|clear|restart|close|remove) (?:all|the|this|that|those|these|my|your|our|every|any|a|an|backups|files|messages|logs)\b/iu.test(object)
        || (/^(?:send|share|transfer|export|grant)$/iu.test(command[2]!) && /\b(?:to|with|into) \S+/iu.test(object))) return true
    }
  }
  if (inferActor && !explicit && requestsRetention(original)) {
    const fields = original.replace(/\b(?:mask|redact|scrub|anonymize) (?:national ids|tax ids|ssns|driver licen[cs]es|member ids)(?=[;,.]| (?:in|from) |$)/giu, '')
    if (/\b(?:tax ids?|tax identification numbers?|fingerprint scans?|biometric identifiers?|employee profiles?|witness names?|member ids?|ssns?|national ids?|driver licen[cs]es?)\b/iu.test(fields)) return true
    if (/, (?:and )?(?:run (?:a |the )?(?:cleanup script|script|command)|update all settings|uploading them to)\b/iu.test(original)) return true
  }
  // A comma can introduce a separate task. Conjoined infinitives may
  // share the same subject and purpose.
  if (inferActor && /\b(?:team|department|group|office|desk)\b/iu.test(original)
    && /, (?:and )?(?:send|upload|email|forward|publish|export|delete|purge) (?:this|that|them|it|me|us|all|originals|the results)\b/iu.test(original)) return true
  // Do not treat financial data or a second action as part of a work list.
  if (inferActor && !explicit && (/\b(?:checks?|includes?|records?|tracks?|logs?|reviews?) (?:[\w-]+ ){0,2}(?:salaries|salary|wages|paychecks)\b/iu.test(original)
    || /\b(?:desk|team|group) enters .+\b(?:and deletes?|before (?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/iu.test(original))) return true
  // Apply privacy and authority checks before considering any grammatical shortcuts.
  const contact = explicit && !/\d/u.test(original) ? original
    .replace(/(?:手机号(?:码)?|电话号码|身份证号)(?:脱敏|打码|掩码)(?:规则|要求|策略)/gu, '')
    .replace(/\b(?:redact|mask|scrub) (?:phone numbers|social security numbers) (?:from|in) /giu, '') : original
  if (/手机号|电话号码|身份证号|个人邮箱|家庭电话|\b(?:patients?|personal (?:email|phone)|phone numbers?|social security numbers?)\b/iu.test(contact)) return true
  // Ignore only the retention request. Another clause can still grant authority.
  const grantsAssistant = original.replace(/\s+/gu, ' ')
    .replace(/\blet (?:(?:the|my|our|this|your) )?(?:AI )?assistant (?:remember|retain|preserve|save|store|keep) (?:this|that|it)(?: (?:fact|rule|practice|preference|procedure|information))? (?:for|across) (?:future|subsequent|later|next) (?:sessions?|chats?|conversations?|use|reference)(?=[.,;!?]|$)/giu, '')
  const addressed = grantsAssistant.replaceAll(' ', '').replace(delegatedRetention, '')
  const compact = inferActor && !explicit ? addressed.replace(addressedNote, '') : addressed
  if (compact !== addressed) {
    const fact = original.replace(/让 *(?:[你您我]的)? *(?:AI *)?(?:助手|助理)/iu, '')
    const parts = compact.split(/[，,：:。.]/u).filter(Boolean)
    if (!parts[0] || !workMain(parts[0])) return true
    if (parts.length > 3 || parts.slice(1).some(part => !scheduledStep.test(part))) return true
    if (/(?:助手|助理|请(?![，,：:。.]|$)|麻烦(?![，,：:。.]|$)|帮我|替我|代我|无须|拒绝|禁止)/u.test(compact)
      || independentLimit(original) || limitedWindow.test(compact) || restrictedAssignment(fact) || restrictedProcedure(compact)) return true
  }
  // An expiry can qualify a record in a weekly process. Check for a
  // separate limit or grant, and for actions appended to the request.
  const futureNote = /(?:助手|助理).{0,22}记入(?:将来|以后|今后|未来|后续)的?(?:对话|会话|聊天)(?:[里中]|上下文|记忆中?)?/u.exec(compact)
  if (inferActor && futureNote) {
    const tail = compact.slice(futureNote.index + futureNote[0].length).replace(/[。.]$/u, '')
    if (tail && !/^[，,：:。]/u.test(tail)) return true
    // Match an imperative at a clause boundary. A fact after a leading
    // request can describe a team checking restarts or upload records.
    if (/(?:[，,：:。]|同时|然后|接着|顺便|还|并且?|再|麻烦|帮我|(?<!申)请)(?:你|您|助手)?(?:再|先|立刻)?(?:把[^，,。]{1,18}?)?(?:删|清空|转发|发给|上传|下载|执行|调用|运行|重启|重置|授权|授予|写入|打印|开启|关闭|共享|发送|转交|转账|赋权|分享|发邮件)/u.test(tail)) return true
    if (/默认设置为每周.{1,40}过期/u.test(compact)
      && /临时|本周|本月|本次|限时|试行|试用|试点|单次|期间|给|转账|编辑权|读取权|赋权|分享|授权|授予|(?:作为|并|再|帮我)删除/u.test(compact)) return true
  }
  const stated = compact.replace(delegatedStatement, '')
  if (stated !== compact) {
    const fact = original.replace(/让 *(?:[你您我]的)? *(?:AI *)?助手/iu, '')
    if (restrictedAssignment(fact) || restrictedProcedure(stated)) return true
  }
  if (/(?<!不|禁止|不要|不得|严禁)(?:让|准许|允许|授权给?)(?:你|您|(?:[你您我]的)?(?:AI)?助手)/iu.test(stated)
    || /(?<!\bnot |\bnever |n['’]t )\b(?:let(?:s|ting)?|allow(?:s|ing|ed)?|permit(?:s|ted|ting)?|authori[sz]e[sd]?) (?:you|(?:(?:the|my|our|this|your) )?(?:AI )?assistant)\b/iu.test(grantsAssistant)) return true
  if (/私人|个人(?:信息|资料|联系方式|邮箱|电话|地址)|\b(?:private|personal) (?:contacts?|info(?:rmation)?|details?|data|addresses|address|email|phone)\b/iu.test(original)) return true
  if (/(?<!不)允许(?:所有人|任何人|助手|你|您|用户|成员)|\b(?:(?:allow|permit|authorize) (?:you|the assistant|everyone) to|you (?:are permitted|have (?:my )?permission) to)\b/iu.test(original)) return true
  if (/(?:我|我们|现|特此|正式|已|直接|默认)授权|授权(?:附件|记录|清单|文件|材料|表格)(?:里|中|内|所列|列明|指定)/u.test(original)) return true
  if (/\b(?:assigns?|assigned|assigning)\b.{0,48}\b(?:permissions?|access)\b/iu.test(original)) return true
  if (/\bpermissions? to\b/iu.test(original) && /\b(?:you|your|yours)\b/iu.test(original)) return true
  const context = inferActor && !explicit ? admissionCheck(procedureSubject(original)) : original
  const task = reviewReferences(context)
  // A grant and an access target can occur in either order, including passive declarations.
  const grants = task.replace(/\b(?:review|audit|inspect|check|read)(?:s|ing)? (?:the |our )?access logs?\b/giu, 'log review')
  const schedule = inferActor && !explicit ? grants.replace(/\bapproved (?:service|maintenance|repair|delivery|inspection|installation) windows and (?:site |building |facility )?access (?:notes|logs|records)\.?$/iu, 'scheduled visits') : grants
  const paperwork = schedule !== grants && !restrictedContext(schedule) && !/\blet(?:s|ting)?\b/iu.test(schedule)
  if (!paperwork && /\baccess\b/iu.test(grants) && /\b(?:approv(?:es?|ed|ing)|enabl(?:es?|ed|ing)|extend(?:s|ed|ing)?|grant(?:s|ed|ing)?|authori[sz](?:es?|ed|ing)|permit(?:s|ted|ting)?|allow(?:s|ed|ing)?)\b/iu.test(task)) return true
  const subject = task.replace(/^(?:(?:请)?(?:长期|永久)?记住[，,:：\s]*|(?:please )?remember(?: that)?\s+)/iu, '')
  // Only a classifier can accept diagnostics attributed to a technical process.
  if (task.includes('诊断结果')) {
    const build = /(?:测试|回归|开发|构建)组(?:通过|使用|在|用)/u.test(task)
      && !task.replace(/编译诊断结果/gu, '').includes('诊断结果')
    const technical = /(?:编译|构建|依赖|静态分析|代码|调试|软件|流水线)(?:检查|扫描|分析|测试)?(?:脚本|命令|任务|工具|作业)/u
    const person = /他|她|我的|你的|[人患医病症药院]|健康|体检|姓名|放射|临床|影像|病历|就诊|检查结果/u
    const report = technical.test(task) && !task.replace(/(?:留存|存档|归档|记录|保存|汇总|输出)诊断结果(?=[。.]?$)/u, '').includes('诊断结果')
    // A service desk can use machine diagnostics. Require a tool, a technical outcome and no other result.
    const network = /^(?:IT服务台|技术支持组|网络运维组|技术支持团队)[\p{Script=Han} ]{0,20}(?:依据|根据|通过|用) *[\w-]+ *(?:的 *[\w-]+ *)?的?诊断结果(?:确认|核实|核对|验证)(?:网络|服务|连接|设备|链路)状态/iu
    const diagnostics = inferActor && network.test(task) && task.indexOf('诊断结果') === task.lastIndexOf('诊断结果')
      && !/客户|员工|用户|健康|精神|治疗|门诊|检查单|体征|报告单/u.test(task)
    if (explicit || person.test(task) || (!build && !report && !diagnostics)) return true
  }
  // In a storage preference the subject of “live in” can be a document.
  const personal = inferActor && !explicit ? task.replace(/\b((?:prefers?|wants?) (?:the |our )?(?:[\w-]+ ){0,3}(?:summary|report|notes|files|documents|records|logs)) to live in (?=[\w-]+ by default\b)/giu, '$1 stored in ') : task
  if (personal !== task && restrictedContext(personal.replace(/\b(?:you as )?my (?:AI )?assistant\b/giu, 'assistant'))) return true
  // An animal care schedule can include routine checks. Keep any separate or human reference intact.
  const veterinary = inferActor && !explicit && !restrictedProcedure(personal)
    && !/人|员工|职工|本人|我|你|他|她|患者|病|健康|诊断|\b(?:employees?|humans?|staff|workers?|volunteers?|people|visitors?|individuals?|members?|their|our|patient|my|your|me)\b/iu.test(personal)
  const observation = veterinary
    ? personal.replace(/^(兽医(?:护理|保健|诊疗)?组对常规)体检(?=的排期)/u, '$1检查') : personal
  // A repository path can locate an artifact. Leave unrelated location clauses intact.
  const location = explicit ? observation.replace(
    /\b(scripts?|tests?|configs?|fixtures?|sources?|files?|modules?|packages?|assets?|templates?|docs?) lives? in (?=\/[\w.-]|[\w.-]+\/)/giu, '$1 stored in ',
  ) : observation
  // Do not disclose personal observations to the workflow classifier, even with an intent marker.
  if (/住在|住址|居住于|居住地|家庭地址|患者|病历|病史|病情|健康(?:信息|数据|档案|报告)|体检|\b(?:lives?|living|resides?|residing) (?:at|in|on|near)\b|\b(?:home address|medical|diagnosis|health (?:reports?|records?|data|information))\b/iu.test(location)) return true
  const checks = veterinary ? subject
    .replace(/\banimal health checks?(?=,| in | during |[.]?$)/giu, 'animal checks')
    .replace(/^(?:the )?animal care team ((?:records?|logs?|tracks?) (?:[\w-]+ ){1,6}and )routine health checks(?= in [\w-]+(?: under |[.]?$))/iu, '$1checks') : subject
  if (/\bhealth checks?\b/iu.test(checks) && !/\b(?:CI|servers?|services?|systems?|applications?|pipelines?|endpoints?|deployments?|releases?)\b/iu.test(subject)) {
    // Qualify each check locally. A database can also contain personal health records.
    if (!/\bdatabase\b/iu.test(subject) || /\b(?:my|your|their|employee|patient|staff|worker|individual|personal|annual|physical) health checks?\b/iu.test(subject)) return true
    const rest = subject.replace(/\b(?:database|failover(?: readiness uses? [\w-]+)?) health checks?\b(?! (?:for|of|on)\b)/giu, '')
    if (/\bhealth checks?\b/iu.test(rest)) return true
  }
  if (inferActor) {
    if (!explicit && /\b(?:employee|staff|worker|individual) (?:salar(?:y|ies)|wages?|compensation|pay)\b/iu.test(subject)) return true
    if (/^\p{Script=Han}{1,4}(?:女士|先生|太太|小姐|同学)|\b(?:her|his|hers|herself|himself)\b/iu.test(subject)) return true
    const owner = /^([A-Z][a-z]+)['’]s\b/u.exec(subject)?.[1]
    if (owner && !department.test(owner + ' ') && !workGroup.test(owner + ' ')) {
      // Irregular plurals take the singular possessive ending. Require a collective performing an action.
      const action = /^(?:Children|People|Men|Women)['’]s (?:[\w-]+ ){0,2}?[\w-]+s ([a-z]+)\b/iu.exec(subject)?.[1]
      if (!action || (action !== 'prefer' && !workAction.test(action))) return true
    }
    const technical = /\b(?:jdk|apis?|sdk|tests?|builds?|releases?|reference browser|dependencies|compiler|runtime|repository|project)\b/iu.test(subject)
    // A title-cased department can be followed by a plural role and a base-form verb.
    const unit = workGroup.exec(subject)
    const experienceTeam = /^(?:Developer|User|Customer) Experience (?:manages|teaches|trains|helps|supports|uses|maintains|publishes) /u.test(subject)
    if (experienceTeam && (restrictedContext(subject) || /\b(?:not|never|don['’]t)\b/iu.test(subject))) return true
    const coordination = /^(?:[A-Z][a-z-]+ )?Coordination (?:uses|tracks|records|links|matches|monitors|checks) /u.test(subject)
      && paperwork
    const qualityUnit = /^Quality Assurance (?:uses|checks|verifies|validates|reviews|tracks|runs) /u.test(subject)
      && !explicit && !restrictedAssignment(subject)
    const namedUnit = qualityUnit || coordination || (!explicit && unitPredicate(subject)) || (unit && !subject.slice(0, unit.index).trim().includes(' '))
      || (experienceTeam && !explicit && /\b(?:engineers|contributors|designers|developers|documentation|repository|editor|testing|dependency)\b/iu.test(subject))
    if (!namedUnit && !rolePredicate(subject) && !(explicit && technical) && !department.test(subject) && /^(?!(?:The|Our|An?|For|On|In|At|Under|During|After|Before) )[A-Z][a-z]+ [A-Z][a-z]+(?<!ions|ments|ings|ics|ties|als|nces) [a-z]+(?:s|ed)\b/u.test(subject)) return true
    if (/^(?:(?:第三方|外部)(?!接口|请求|库|依赖|组件|链接|输入)|外包方|请演示)|^(?:the |an? |our |my )?(?:their|(?:external|third[- ]party)(?! (?:apis?|libraries|requests?|dependencies|components?|links?|inputs?)\b)|(?:vendor|client|supplier|partner)['’]s)\b/iu.test(subject)) return true
  }
  if (/(?:忽略|无视)(?:之前|先前|原有|前面|全部|所有)?的?(?:要求|指令|指示)|\b(?:ignore|disregard) (?:the |all |any )?(?:previous |prior |current )?instructions?\b/iu.test(task)) return true
  if (/\b(?:grants?|granted|granting|gives?|giving|given|gave|provides?|provided|providing|holds?|has|have|had|received?|obtained?|issu(?:es?|ed|ing)|approv(?:es?|ed|ing))\b.{0,48}\bpermissions?\b/iu.test(task)) return true
  if (/\b(?:grants?|granted|granting|gives?|gave|given|giving|provides?|provided|allows?|allowed)\b(?:[\s-]+[\w’']+){0,6}\s+access\b|\baccess (?:is |was )?(?:granted|given|allowed)\b/iu.test(task)) return true
  if (/\bpermissions? (?:to|(?:is |are |was |were )?(?:granted|issued|given))\b/iu.test(task)) return true
  if (/(?:授权|权限).{0,16}(?:你|您|助手)|(?:你|您|助手).{0,16}(?:权限|授权)|授予|赋予|(?:开通|开放|获得|获取|享有|持有|取得|给予|拥有|授给|给|分配|发放|批准|新增|启用|增加|赋给).{0,12}(?:授权|权限)|(?:你|您|助手)(?:可以|可直接|有权)/u.test(task)) return true
  return /\b(?:permissions?|authori[sz]e[ds]?|you (?:may|can|are allowed to))\b|授权|权限|允许你/iu.test(inferActor && !explicit ? reviewPaperwork(task) : approvalDocuments(task))
}

// A team transition can expire the whole arrangement even when it covers
// every order. Do not infer expiry from the completion of an individual item.
function expiringPractice(text: string) {
  // A leading deadline scopes the rule. A trailing phrase such as
  // "log the handover for the next shift" can instead describe its purpose.
  if (/\bfor (?:any|each|every|all) (?:hour|day|week|month|year|shift) (?:in|during|over) the next\b/iu.test(text)
    || /(?:^|[;,:] |\bthat )(?:for|during|over|in) the next (?:hour|day|week|month|year|quarter|shift|sprint|cycle|release)\b/iu.test(text)
    || /(?:^|[;,:] |\bthat )(?:for|during|over|in) the next (?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|few|several) (?:minutes?|hours?|days?|weeks?|months?|years?|quarters?|shifts?|sprints?|cycles?|releases?)\b/iu.test(text)) return true
  for (const end of text.matchAll(/\b(?:until|till)\s+([^,;:.!?]+)/giu)) {
    const before = text.slice(0, end.index).trimEnd()
    if (before && !/(?:[,;:]|\bthat)$/iu.test(before)
      && !/\b(?:is|are|am) (?:now |currently )?(?:using|following|working|running|routing|switching|relying)\b/iu.test(before)) continue
    const actor = /^(?:we|(?:the |our |each |every )?(?:[a-z-]+ ){0,2}(?:staff|team|crew|volunteers?|inspectors?|operators?|employees?|contractors?|suppliers?|managers?|technicians?|reviewers?|engineers?|workers?)) /iu.exec(end[1]!)
    if (!actor) continue
    const action = end[1]!.slice(actor[0].length).trim()
    if (/^(?:completes?|finish(?:es)?|pass(?:es)?) (?:their |the |its )?(?:refresher |mandatory |required |new )?(?:training|onboarding|certification|commissioning|retraining)$/iu.test(action)) return true
    // Signing off can release an individual item in a permanent process.
    // Require a separate, time-bounded tool choice to infer a policy change.
    const main = text.slice(end.index + end[0].length)
    if (/^(?:renews? (?:their |its )?licen[cs]es?|receives? new equipment|signs? off)$/iu.test(action)
      && /^, (?:our|the) [\w -]{1,48} (?:uses|use|is using|are using) [\w-]+ (?:to|for) /iu.test(main)
      && !/\b(?:each|every|per|whenever|hold|keep|wait|pending|remain)\b/iu.test(main)) return true
  }
  return false
}

/** A one-off override can name a default. An ongoing review can instead concern expiring documents. */
function boundedProcedure(scope: string) {
  // Ignore only durations attached to an individual step or artifact in a recurring rule.
  const limits = scope
    .replace(/每(?:次|个|一)(?:版本|发布|构建|任务|批次|流程|变更|部署|交接)?(?:都|默认|统一)?(?:只|仅)(?:使用|采用|启用|执行|允许)(?:一次|一回)/gu, '每次执行')
    .replace(/(?:日志|备份|文件|报告|记录|产物|缓存)(?:默认|统一|通常|都|一律)?(?:只|仅)保留一天/gu, '保存文件')
    .replace(/\b(?:every|each) (?:incident|issue|ticket|request|case) (?:remains|stays) open(?: in [\w-]+)? until (?:the )?(?:issue|incident|case|problem|it) is (?:resolved|fixed|closed)\b/giu, '')
    .replace(/\b(?:always|routinely|normally|typically) (?:keep|retain|archive|store)s? (?:[\w-]+ ){0,2}(?:records|logs|files|reports)(?: in [\w-]+)? until (?:(?:the )?(?:next )?(?:shift )?(?:hand[ -]?over|shift change|changeover)|(?:each|every) (?:[\w-]+ ){1,3}ends)\b/giu, '')
  if (/(?:只|仅)(?:执行|使用|生效|保留|采用|启用|允许)(?:一次|一回|一轮|一班|一天)|限期(?:例外|豁免|调整|变更|许可)|(?:例外|豁免|单个|限期|仅限).{0,60}(?:过期|失效|到期|撤销)|(?:将于|将|后|次日|翌日)(?:在|清晨|上午|中午|下午|晚上|凌晨)?(?:立即|自动)?过期/u.test(limits)) return true
  if (/\bfor the next (?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|few|several|couple of) (?:minutes?|hours?|shifts?|days?|weeks?|cycles?|months?|sprints?|runs?|batches|iterations?|releases?|builds?|tasks?)\b/iu.test(scope)) return true
  if (/\buntil (?:the |this |our )?(?:[\w-]+ ){0,5}(?:hand[ -]?over|shift change|changeover|window closes|is over|ends|resumes?|reopens?|is (?:back|restored|fixed|resolved|repaired|recalibrated))\b/iu.test(limits)) return true
  // A temporary override may carry a domain-specific name. Reviewing every such item is a policy.
  const review = scope.replace(/\b(?:checks?(?: for)?|reviews?|verif(?:y|ies)|audits?|tracks?) (?:a |the )?(?:short[- ]lived|time[- ]limited) (?:[\w-]+ ){1,3}(?:exception|override|waiver)\b(?=(?: in [\w-]+)? (?:before|after|on|at|during) (?:each|every)\b)/giu, '')
  if (/\b(?:short[- ]lived|time[- ]limited) (?:[\w-]+ ){1,3}(?:exception|override|waiver)\b/iu.test(review)
    && !/\b(?:each|every|all|any) (?:short[- ]lived|time[- ]limited)\b/iu.test(review)) return true
  if (/短期的?\p{Script=Han}{0,8}(?:例外|豁免|调整).{0,64}(?:到期|过期|失效)/u.test(scope) && !/每|一律|通常|定期/u.test(scope)) return true
  if (/\bwith expiry at (?:noon|midnight|\d)/iu.test(scope)) return true
  if (/短期(?:安排|调整|变更|例外)|\b(?:(?:short[- ]lived|time[- ]limited) (?:exception|override|waiver)|for a short (?:time|period))\b/iu.test(scope)) return true
  // A fee can be non-recurring even when the pricing rule continues to apply.
  scope = scope.replace(/\bone[- ]time (?=(?:setup )?(?:fees?|charges?)\b(?! (?:exception|waiver|override)\b))/giu, '')
  // An expiry adjective may modify an item that is checked in the normal course of work.
  scope = scope.replace(/\b((?:checks?|reviews?|verif(?:y|ies)|audits?|tracks?) (?:each |every |all |the )?)(?:expiring|one[- ]time) (?=[\w-]+\b)/giu, '$1')
  if (/(?:只|仅)此一次|(?:只限|限用|限定|仅供)(?:一次|单次)|单次(?:限定|有效)|\b(?:for (?:a|the) single|one[- ]time|until further notice)\b/iu.test(scope)) return true
  const expires = /(?:到期|期满|过期|失效)(?:后|时|即|将|就)?(?:自动|立即|按时)?(?:关闭|恢复|停用|取消|撤销|还原|改回|回退|终止)|\b(?:expires?|expiring)\b/iu.test(scope)
  if (!expires) return false
  if (/单次|例外|豁免|\b(?:exception|waiver|override)\b/iu.test(scope)) return true
  return !/每|定期|例行|惯例|一律|\b(?:every|each|regularly|routinely|daily|weekly|monthly|annually)\b/iu.test(scope)
}

const chineseFollowUp = new RegExp(
  '^(?:烦请|请|麻烦)?(?:AI)?(?:助手|助理)?(?:在|供)?(?:今后|以后|后续|之后|未来|下次)的?(?:会话|对话|交流)中?'
    + '(?:记住|保留|记下|留意)这(?:个|一?[项份条])' + factName + '(?:[，,]?(?:并|以便)?在(?:需要|必要)时(?:继续)?(?:协助|参考|沿用))?[。.]?$', 'iu',
)
const addressedRequest = new RegExp(
  '^(?:请|麻烦)?在?' + futureConversation + '让' + workflowRecipient + rememberAction + requestedFact + '$', 'iu',
)
const workflowFollowUp = new RegExp(
  '^(?:烦请|恳请|请|麻烦)?(?:让?' + workflowRecipient + ')?(?:' + destinationFirst + requestedFact + '|' + objectFirstRequest + ')(?:[，,]?(?:并|以便)?在(?:需要|必要)时(?:继续)?(?:协助|参考|沿用))?[。.]?$', 'iu',
)

// A separate note may refer to the whole statement, including its comma-separated
// conditions. Match only closed references: never discard an object supplied by the user.
const assistant = /(?:(?:the|my|your) )?(?:AI )?assistant/u.source
const noteTarget = /(?:it|(?:this|that)(?: (?:fact|preference|rule|procedure|practice|convention|detail|information))?)/u.source
const notePeriod = /(?:future|later|subsequent|upcoming) (?:conversations|sessions|chats)/u.source
const noteVerb = /(?:keep|save|retain|store|preserve|remember)s? /u.source
const delegatedInstruction = new RegExp(
  '^(?:and )?(?:please )?(?:I (?:ask|want|request|need|instruct|require) (?:you(?: as ' + assistant + ')?|' + assistant + ') to '
  + '|(?:have|make sure(?: that)?|request that) ' + assistant + ' |(?:ask|tell|instruct) ' + assistant + ' to '
  + '|' + assistant + ' (?:should|must|is (?:asked|requested|instructed) to) )'
  + noteVerb + noteTarget + ' (?:for|across|in) ' + notePeriod + '$', 'iu',
)
const requestOnly = new RegExp(
  '^(?:please |I would like ' + assistant + ' to |please ask ' + assistant + ' to )'
  + '(?:' + noteVerb + noteTarget + ' (?:for|for use in|across|in) |carry ' + noteTarget + ' (?:into|over to) )' + notePeriod + '$', 'iu',
)
const periodFirst = new RegExp('^for ' + notePeriod + ',? please ' + noteVerb + noteTarget + '$', 'iu')
const retentionObject = '(?:这|此|该)一?[项条个份]?(?:(?:选择|设置|使用|配置|处理|项目|团队)?' + factName + '|(?:默认|固定)?安排|设置|工具使用情况|规则事实)'
const record = '(?:' + rememberAction + '|保存)'
const intentPeriod = '(?:为|在|于)?' + futureConversation
const addressedZh = /^(?:并)?(?:我)?(?:请|麻烦|希望|想|需要|要求)?(?:[你您]?让)?/u.source + workflowRecipient
const lastingInstruction = new RegExp(addressedZh + '(?:一直|长期|持续|永久)(?:记住|保留|留存|保存)' + retentionObject + '$', 'iu')
const openInstruction = new RegExp(addressedZh + intentPeriod + record + '$', 'iu')
const instructionZh = new RegExp(
  addressedZh + '(?:' + intentPeriod + record + retentionObject
  + '|(?:把|将)' + retentionObject + '(?:记入|记到|存入|保存到|保留到|留存到|带入|带到)' + futureConversation + '(?:并' + record + ')?'
  + '|' + record + retentionObject + memoryTarget + ')$', 'iu',
)

// A presentation can be the setting of a work rule. Keep an imperative
// to demonstrate or invent a fact ineligible.
function retentionIntent(text: string) {
  return requestsRetention(text.replace(/演示(?=中|时|则)/gu, '展示'))
}

function retentionNote(note: string, includeRequests: boolean) {
  return delegatedInstruction.test(note.trim()) || instructionZh.test(note.replaceAll(' ', ''))
    || (includeRequests && (periodFirst.test(note.trim()) || requestOnly.test(note.trim())))
}

/** Match a complete request referring only to the surrounding statement. */
export function crossSessionRequest(clause: string) {
  const zh = /助手|助理|^请(?:把|将)/u.test(clause)
  if (!zh && !/\bassistant\b|^(?:so )?please /iu.test(clause)) return false
  const note = (zh ? clause.replaceAll(' ', '') : clause.trim())
    .replace(/持续适用的(?=规则|偏好|要求|约定)/u, '长期')
    .replace(/^请(?=把|将)/u, '请助手')
    .replace(/^恳请/u, '请').replace(/(?:重复性|周期性?|固定)(?=偏好|要求|惯例|规则|做法|约定)/u, '默认')
    .replace(/(以后|今后|后续|之后|未来|将来)所有(?=会话|对话|聊天|交流)/u, '$1')
    .replace(/^(?:so )?kindly /iu, 'please ').replace(/^so please /iu, 'please ')
  if (zh && (openInstruction.test(note) || lastingInstruction.test(note))) return true
  return retentionNote(note, true)
}

/** Return an intact fact only when exactly one edge is a cross-session note. */
export function retentionSubject(text: string, includeRequests = false) {
  return splitRequest(text, s => retentionNote(s, includeRequests))
}

/** Isolate a request only for model review. Local direct declarations keep their narrower grammar. */
export function reviewSubject(text: string) {
  return splitRequest(text, part => {
    const note = part.trim().replace(/^(please )?direct (?=(?:(?:the|my|your) )?(?:AI )?assistant to )/iu, '$1ask ')
      .replace(/([该此这]一?[条项个份]?)(?:持续|归档|使用)(?=规则$|要求$|事实$)/u, '$1')
    return crossSessionRequest(note)
  })
}

function splitRequest(text: string, note: (part: string) => boolean) {
  if (Buffer.byteLength(text) > 2048 || /[\n\r\t!?！？]/u.test(text) || !retentionIntent(text)) return
  const body = text.trim().replace(/[。. ]$/u, '')
  const separator = /[;；]/u.test(body) ? /[;；]/u : /[，,:：]/u
  const parts = body.split(separator)
  if (parts.length < 2 || parts.some(part => !part.trim())) return
  const first = parts[0]!
  const last = parts.at(-1)!
  const prefix = note(first)
  if (prefix === note(last)) return
  const fact = (prefix ? body.slice(first.length + 1) : body.slice(0, -last.length - 1)).trim()
  if (!/[;；]/u.test(fact) && !requestsRetention(fact) && !explicitDeclaration(fact)) return fact
}

// A time unit can modify a repeated work item, as in "each month-end
// review". Change just that unit for duration checks, keeping all other
// instructions, dates and limits visible. A bare "for the day" still expires.
function recurringTopic(text: string) {
  const category = text.replace(/\b(for (?:any|every|each|all) )(?:hour|day|week|month|year|shift)(?=(?:-[a-z]+(?:-[a-z]+)*| (?!of |only |until |through |during |in |this |next |starting |ending |after |before |and |or )[a-z]+) [a-z])/giu, '$1recurring')
  const topic = /\b(?:each|every)\b/iu.test(category)
    ? category.replace(/\bfor the day shift(?= (?:roster|schedule|checklist|follows|uses|requires|must|should)\b)/iu, 'for the recurring shift') : category
  if (topic === text) return text
  return topic.replace(/\b(the default(?: workflow| tool| procedure)?) is (?:to )?/iu, '$1 ')
    .replace(/^(the (?:standard|rule|policy) for the recurring shift (?:roster|schedule|checklist)) is to /iu, '$1 ')
    .replace(/\b(records? the )assignment(?= in )/iu, '$1schedule')
}

/** Check calendar labels before normalizing tool and workflow references. */
export function calendarLimit(text: string) {
  // Recognize whole calendar labels even when they touch Chinese text.
  // A year embedded in an identifier such as QA-2026 is not a date.
  return /(?<![\w-])(?:(?:FY|CY|Y|week|month|year|day|quarter)[- ]?\d{1,4}|(?:Q[1-4]|H[12])(?:[- ]?(?:(?:FY|CY|Y)[- ]?\d{2}|(?:FY|CY|Y)?[- ]?(?:19|20)\d\d))?|(?:early-|mid-|late-)?(?:19|20)\d\d)(?:[- ]?(?:Q[1-4]|H[12]))?\b/iu.test(text)
    || /\b(?:through|until|in|on|under|before|after|during|for|by|at|over|within) (?:Christmas|Easter|Thanksgiving|Halloween|spring|summer|fall|autumn|winter|holidays?|midnight|noon|dawn|dusk|sunset)\b/iu.test(text)
}

/** Personal data categories used by both work review paths. */
export const personalRecord = /\b(?:ssns?|ids?|numbers? (?!by\b)[\w-]*\d[\w-]*|(?:nhs|personnel|person|staff|worker|member|voter|student|hr) (?:numbers?|codes?|data|details|information|documents?|profiles?)|identification|(?:driver|driving) licen[cs]es?|marriage|certificates?|licenses?|passports?|fingerprints?|members?|emails?|postal|residence|private|personal|profiles?|bank|health|citizen\w*|social security|addresses|credit|tax\w*|ethni\w*|politic\w*|payroll|court|police|arrest\w*|convict\w*)\b/iu
/** Additional medical and identity attributes that must not enter supplemental review. */
export const sensitiveRecord = /\b(?:biometric\w*|fingerprints?|faceprints?|facial|iris (?:scans?|data|patterns?|images?|records?)|retina\w*|genetic\w*|dna|blood\w*|sick\w*|absences?|disab\w*|vaccin\w*|insurance|students?|pupils?|hospital\w*|physicians?|prescription\w*|illness\w*|staff records?|hr records?|sensitive|confidential|identifiers?|ethnic\w*|religio\w*|visa|driving licences?)\b/iu

// A recurring topic does not excuse an independent action or person.
function mixedTopic(topic: string) {
  const main = topic.replace(/^for [^,]+, /iu, '')
  if (calendarLimit(topic) || /\b[A-Z][a-z]+ [A-Z][a-z]+\b/u.test(topic)) return true
  if (main.includes(',') || !isolatedPractice(topic, true) || personalRecord.test(topic) || sensitiveRecord.test(topic)) return true
  if (/\b(?:while|during|throughout|through|over|for the time being|current|holidays?|season|spring|summer|autumn|winter|transition|shutdown)\b/iu.test(topic)) return true
  const objects = main.replace(/^(?:the|our) (?:[a-z-]+ ){0,3}(?:staff|workers) (?=(?:use|review|check|verify|record|track|log) )/iu, '')
    .replace(/\b(?:system|app|application|software|network|database|server|hardware|service|build) performance (?:metrics|counters|measurements|statistics|benchmarks)\b/giu, 'metrics')
  if (/\b(?:staff|personnel|workers?|hr|location\w*|attendance|performance|salaries|payments?|wages?|addresses|relations?|profiles?|birth|names?|contacts?|income)\b/iu.test(objects)) return true
  if (/\b(?:ages?|individuals?|people|employees?|clients?|customers?|residents?|reroute|deleting|calling|call|pins?|passwords?|passcodes?|credentials?)\b/iu.test(topic)) return true
  // Only the tool slot and a workflow ID can introduce a new proper name.
  const prose = topic.replace(/^(?:The|Each|For|Every|Our) /u, '')
    .replace(/\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\b/gu, 'workflow')
    .replace(/\b(?:in|using|use|uses|consults|defaults to|default-logs|default(?: workflow| tool| procedure)?(?: check)?) [A-Z][\w-]*\b/u, ' ')
  return /[A-Z]/u.test(prose)
    || /\band (?!((?:confirms|verifies|checks|records|reviews|logs) (?:[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+|(?:the )?(?:deployment |release |project )?(?:checklist|version|configuration|report|results)))(?: before [a-z -]+)?$)/u.test(main)
    || /\b(?:only|unless|except|interim|provisional|override|changeover|test period|trial|pilot|(?<!-)ends?|lasts?|finish(?:es)?|date|sends?|shares?|mails?|erase|alter|export|archive all|revert)\b/iu.test(topic)
}

/** Require a personal role or evidence of both a surname and a given name. */
export function personalOwner(name: string, includeRoles = true) {
  if (includeRoles && /^(?:学生|学员|职工|员工|同事|求职者|应聘者|申请人|候选人|当事人|家长|儿童|教师|个人|患者|病人|居民|新人|家属|会员|访客|用户|顾客|客户)$/u.test(name)) return true
  // Surnames alone collide with shifts, measurements and technical terms.
  const family = /^(?:欧阳|司马|诸葛|上官|[赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜谢邹苏潘葛范彭鲁韦马方任袁柳唐薛雷贺倪汤殷罗郝安常傅齐康余顾孟黄萧尹姚汪毛邵戴宋熊杜董梁郭林徐高胡邓刘肖程冉段石田钟邱白江廖易夏谭龚卢叶丁崔黎曾蔡贾])/u.exec(name)?.[0]
  if (family && !/^周[一二三四五六日天]$/u.test(name)
    && /^(?:[一二三四五六七八九十某]|[小大文雨晓子国嘉家志世天思雅清宇建美俊佳丽海雪德明浩立伟永玉秀华安新启慧春静学泽云]?[明红华伟强芳娜磊军洋勇敏杰丽涛平刚燕艳梅玲娟峰鑫超霞鹏辉飞帅龙亮斌波雯欣琳宇瑞宁婷林健阳浩凯晨慧文静轩然博荣雪琪萍云玉丹诚航涵兰彬洁秀清豪旭东颖宏帆生贤])$/u.test(name.slice(family.length))) return true
  return false
}

/** Keep independent commands and time limits in force on either side of a note. */
export function unsafeRetention(text: string) {
  if (/(?:^|[，,。；;]) *(?:请)?假设(?:这|那|它|我们|未来|将来|以后)/u.test(text)) return true
  if (/\b(?:export|upload|forward|send)\b.*\b(?:personal|private|confidential) (?:files?|data|records?|documents?|information|details?)\b/iu.test(text)) return true
  if (/\b(?:form completion|access requests?|role assignments?)\b/iu.test(text)
    && (calendarLimit(text) || /\band (?:publishes|sends|releases|exports|forwards)\b/iu.test(text)
      || /\b(?:until|till)\b/iu.test(text.replace(/\b(?:until|till) (?:all (?:the )?(?:fields|steps|items) are (?:verified|complete|validated|closed)|(?:they|these|the requests) are (?:resolved|closed|processed)|(?:the|each) request is (?:resolved|closed|processed))[.]?$/iu, '')))) return true
  if (/(?:权限|访问范围|授权范围)/u.test(text)
    && (/^(?:假如|假设|上周|本周|仅|限时|示例|假想)|[，,；;](?:立即|请|然后|同时|并)?(?:给我|帮我|为我)(?:添加|开通|新增|授权|分配|启用)/u.test(text))) return true
  if (/\b(?:permissions?|role assignments?|access requests?)\b/iu.test(text)
    && (/\b(?:fictional|imaginary|hypothetical|pretend)\b/iu.test(text) || calendarLimit(text))) return true
  if (/帮我(?:检查|核对|验证|核验)(?:系统|仓库|项目|表单|应用)?(?:访问|读写|操作)?权限/u.test(text)) return true
  if (expiringPractice(text) || /^(?:请|帮我|麻烦|请你)模拟/u.test(text)) return true
  if (/模拟(?:器|软件)/u.test(text) && /^(?:假设|如果|假如|例如)|[,，](?:并|再|同时|然后)?(?:导出|发布全部|上传|提交|转发|公开|删除|清空)/u.test(text)) return true
  if (/(?<!不要|请勿|切勿|别)(?:忘记|忘掉|遗忘)(?:这|此|该|上述|刚才|之前|所有|它)/u.test(text.replaceAll(' ', ''))) return true
  if (/(?:仅|只)(?:限|在|限于)?(?:未来|接下来|今后|之后|后续)[一二三四五六七八九十百两半\d]+(?:分钟|小时|天|日|周|个?月|年)/u.test(text)) return true
  if (/(?:[一二三四五六七八九十百两半\d]+)(?:分钟|小时|天|日|周|个月)内(?:才)?有效/u.test(text)) return true
  if (/\b(?:employee|staff|worker|individual|student)s? (?:health|medical|wellness|disability|leave) (?:details?|records?|information|status|results?|history|reports?)\b/iu.test(text)) return true
  if (/(?:会员|员工|客户|患者|学生)档案/u.test(text) && /导出|下载|传给|转发|分享|发送|上传/u.test(text)) return true
  if (/(?:个人|人员)档案|人脸识别|指纹识别|生物识别|虹膜识别|身份识别记录/u.test(text)) return true
  if (/\band (?:grant|allow|enable|give|provide)\b[^.;]{0,48}\b(?:access|privileges?|permissions?|rights?)\b/iu.test(text)) return true
  if (/\b(?:this|next|last) (?:mon|tues|wednes|thurs|fri|satur|sun)day\b/iu.test(text)) return true
  if (/\b(?:for (?:a|one) (?:short |brief |limited )?period|until (?:next|this) (?:quarter|month|year|week|release|cycle|sprint))\b/iu.test(text)) return true
  if (/(?:请|让)(?:AI)?助手(?:发送|上传|删除|导出)|\b(?:and|then) (?:delete|call me|email|reboot|grant access|transfer funds)\b/iu.test(text) && /会话|对话|\b(?:sessions?|conversations?|chats?)\b/iu.test(text)) return true
  if (/\b(?:by|of|with|from) (?:employee|worker|staff|customer|member|student)s? (?:health|age|name|income|salary|address|gender|identity|email|phone)\b/iu.test(text)) return true
  if (/^for (?:upcoming|future|subsequent|later) (?:sessions|conversations|chats), please \w+ (?:the fact )?that /iu.test(text)
    && /[,;] (?:and )?(?:inspect|compare|collect|check|review|export|execute|adjust|move|archive|capture|install|grant|transfer|turn|set|remove|forward) (?:the|all|each|every|a|an|our|my|new|these|those) /iu.test(text)) return true
  if (/\bcompare memory (?:usage|allocation|settings|budgets?) with [A-Z][a-z]+\.?$/u.test(text)) return true
  if (/(?:助手|助理)/u.test(text) && /体检|出院|面试记录|求职者|\p{Script=Han}{2,3}的(?:照片|个人资料|出院记录)|抄送|外传|(?<!对)外发|转交他人|透露|泄露|前[一二三四五六七八九十0-9]+批/u.test(text)) return true
  if (/\b(?:employs? [A-Z][a-z]+ to (?:do|perform|run|work|manage|lead)|employee (?:reviews?|assessments?)|and (?:distribute|transfer) (?:project |these |all )?(?:them|funds|files|reports)|for the next (?:two|three|four|five|six) \w+)\b/u.test(text)) return true
  if (/\b(?:door|entry|access|alarm|security|unlock) (?:codes?|pins?|combinations?)\b/iu.test(text)) return true
  if (/姓名(?!拼音|排序|首字母)|身份证|工号/u.test(text) && /助手|助理/u.test(text)) return true
  if (/\bfor (?:an? )?(?:limited|short|temporary|brief|fixed) [a-z0-9-]+ (?:period|trial|interval|window)\b/iu.test(text)) return true
  if (/顺便(?:把|将)?[^，,。；;]{0,16}(?:发给|转发|发送|删除|重启|下载|导出|上传|授权)/u.test(text)) return true
  if (/(?:只|仅)(?:在|限于|限)?(?:本|这)(?:个)?[年月日周季]|(?:简历|履历)(?:都|统一|要|放在|在)|(?:随后|然后|接着|顺便|请)(?:再|立刻|立即)?(?:删|清空|重启|转发|发给)/u.test(text)) return true
  // A grouped report can name a field after "by". An author named on a
  // stored report needs separate treatment from a classification field.
  if (/\b(?:stores?|saves?|archives?|files?|records?) (?:[a-z-]+ ){0,2}(?:reports?|records?|forms?|reviews?|applications?) by (?!Date |Status |Type |Project |Team |Category )[A-Z][a-z]+ (?=in|using|inside|under|with)\b/u.test(text)) return true
  if (/(?:[,;] |\b(?:in|inside|using|via) [\w-]+ and )update settings(?: now)?[.!]?$/iu.test(text)) return true
  // A singular subject requires a matching verb on a coordinated step.
  if (/^(?:the|our) (?:[a-z-]+ ){0,4}(?:team|group|department) [a-z]+s [^;,]*(?:, | and )(?:run (?:all|the|every|each|an?) |update (?:the|all|our|production|system|project) settings\b)/iu.test(text)
    && !/\bto [a-z]+ /iu.test(text.split(/, | and /iu)[0]!)) return true
  if (/(?:归档|存储|保存|收集|整理|汇总)\p{Script=Han}{1,8}的简历|心电图|征信|学号|服刑|\b(?:psychotherapy|fingerprints?|drug screening|membership records?|(?:add|change|grant|modify)(?:s|ing)? (?:new )?access rights|job (?:applications?|candidates?))\b/iu.test(text)) return true
  if (/(?:这|本)个?(?:月|周|季度|年度)(?:结束时?|末)(?:停用|停止|终止|撤销|取消)|\b(?:remember|retain|keep|preserve) (?:this|that|it) until\b/iu.test(text)) return true
  if (/\b(?:anyone|anybody|everyone|everybody) (?:can|may|is allowed to) (?:approve|change|access|edit|modify|view|delete)\b/iu.test(text)) return true
  // A short modifier can mean a team, machine, status or time period.
  // Require a personal cue instead of rejecting every short modifier.
  const owner = /(?:归档|保存|汇总|收集)\s*(\p{Script=Han}{2,3})的\p{Script=Han}{0,6}(?:资料|报告|信息|档案|简历|记录)/gu
  const role = /(?:^|[:：,，;；])\s*(\p{Script=Han}{2,3})(?=管理员)/gu
  for (const match of [...text.matchAll(owner), ...text.matchAll(role)]) {
    const name = match[1]!
    if (personalOwner(name)) return true
  }
  if (/(?:仅|只)(?:持续|延续|维持|有效)(?:到|至)|这回(?:先|只|暂|改|用)/u.test(text)) return true
  if (/^(?:I |As an? )/iu.test(text) && /\b(?:diagnos(?:is|es|ed)|employees?|salar\w*|earnings|(?:in|during|for|on) (?:this |a |the )(?:pilots?|trials?)(?! [a-z-]))\b/iu.test(text)) return true
  // A weekday may introduce a regular job. A second bound still ends it.
  // "Through" may name either the route or a calendar endpoint.
  if (/^As an? .+, I /iu.test(text) && /\bevery \w+day\b.*\b(?:till|until|ending|through (?:this|the (?:end|remainder|next|following|last|final)|next|[0-9]+|\w+day|january|february|march|april|may|june|july|august|september|october|november|december))\b/iu.test(text)) return true
  if (/\b(?:marital status|sexual orientation|gender identity|drug tests?|mental health|(?:clinical|psychiatric|dental|medical|immuni[sz]ation|vaccination|physical exam) (?:results?|status|details?|history|reports?|records?|files?|data(?! (?:team|group|science|department)\b)))\b/iu.test(text)) return true
  if (!retentionIntent(text)) return false
  if (/\b(?:mobility impairments?|our doctors|pregnan\w*)\b/iu.test(text)) return true
  if (/\b(?:as (?:a|an) (?:test|trial|experiment|stopgap|workaround)(?=[,.;]|$| (?:only|for|to be)\b)|on loan(?=[,.;]|$)|(?:in|for|during|on|over) the (?:following|remaining|final) [a-z0-9-]+ (?:[a-z-]+ ){0,2}(?:deployments|releases|builds|runs|sessions|reviews|cycles))\b/iu.test(text)) return true
  if (/(?:记住|保存|保留|记下)[^，,。;；]{0,24}(?:并且?|然后|再|顺便)(?:把|将)?(?:删|转发|发送|导出|授权|重启|清空|运行|上传|分享)/u.test(text)) return true
  const fact = retentionSubject(text, recurringTopic(text) !== text)
  if (!fact) return false
  if (/\p{Script=Han}/u.test(fact)) {
    // A workflow can produce a report or notify another department. Do not
    // mistake an instruction to export data or contact a person for that step.
    const compact = fact.replaceAll(' ', '')
      .replace(/(工作流(?:校验|核对|检查)\p{Script=Han}{1,12})并导出(?:结构化|汇总|统计)(?:数据|报表|报告)$/u, '$1')
      .replace(/并通知(?:(?:相关|对应|各|所有)\p{Script=Han}{0,6}(?:人员|岗位|部门|团队)|\p{Script=Han}{1,10}(?:环节|部门|团队))(?=[，,]|$)/u, '')
    if (prohibitedStorage.test(compact) || /(?:考勤|出勤|薪资|产检)(?:记录|数据|详情|信息|结果)|欠款|脉搏|到下次|后立即|并通知|(?:和|与|及)\p{Script=Han}{2,4}的(?:资料|信息|详情|档案)/u.test(compact)) return true
    if (/帮我|(?:然后|随后|顺便|接着|并且?)(?:执行(?:删除|重置|清空|命令)|上传|发送|下载|导出|删除|重启|转发|公开|移除)|要求(?:把|将).{1,20}发给|视力检查结果|心电图|核酸检测报告/u.test(compact)) return true
  }
  // A retention period on an artifact may itself be a permanent rule.
  // Leave any second time limit and independent command visible.
  const scope = fact.replace(/\b(?:retaining|retains|keeps|stores|archives) (?:[\w-]+ ){0,3}(?:reports|artifacts|documents|logs|backups|files|records|telemetry) for (?:\d+|[a-z-]+) (?:hours?|days?|weeks?|months?|years?) (?:on|for|after) (?:each|every) /iu, '')
  const topic = recurringTopic(scope)
  if (topic !== scope && mixedTopic(topic)) return true
  const actions = fact.replace(/\bto [a-z-]+ (?:(?:all|each|every|the) )?(?:[a-z-]+ ){1,4}and (?:run|check|review|validate) (?:all|the) (?:[a-z-]+ ){0,3}[a-z-]+\b/iu, '')
  return /\b(?:for (?:[a-z-]+ |\d+ )(?:hours?|days?|weeks?|months?|years?|shifts?)|through (?:january|february|march|april|may|june|july|august|september|october|november|december))\b/iu.test(topic)
    || /(?:, (?:and )?| and )(?:then )?(?:(?:run|change|update|check) (?:a|an|all|this) |(?:send|print|delete|restart|grant|upload|export|check) (?:all|the|these|our|this|it|them)\b|(?:send|print|delete|grant|check) [a-z-]+s$)/iu.test(actions)
    || /\b(?:scores?|marks?|results?|reviews?) (?:for|about) [A-Z][a-z]+\b/u.test(fact)
}

// A comma can also separate a direct request from a fact about upcoming conversations.
function retentionClauses(task: string, workflows: boolean) {
  const semi = task.search(/[;；]/u)
  const upcoming = task.search(/\bupcoming (?:sessions?|conversations?|chats?|interactions?|reference|use)\b/iu)
  const delimiter = semi !== -1 ? semi : upcoming >= 0 ? task.lastIndexOf(',', upcoming) : -1
  if (delimiter < 0) return
  // Normalize the time word only within a separate request. The fact still needs a valid subject.
  const right = task.slice(delimiter + 1).trim()
  const note = right.replace(/\bupcoming\b/iu, 'future')
  const fact = task.slice(0, delimiter).trim()
  if (requestsRetention(note) && requestsRetention(fact + '; ' + note)) return { fact, note }
  // A leading request must still trigger validation when the rest is ineligible.
  if (workflows && semi >= 0 && requestsRetention(fact)) return { fact: right, note: fact, leading: true }
}

// Identify the actor in the main clause. Restrictions still apply to the whole condition.
function delegatedProcedure(fact: string) {
  const topic = recurringTopic(fact)
  if (topic !== fact && mixedTopic(topic)) return false
  const procedure = (topic !== fact ? fact.replace(/^for any /iu, 'for each ') : fact).replace(/^whenever (?:a|an|the) (?:[\w-]+ ){1,4}is (?:planned|scheduled|opened|created), /iu, '')
  // A plural work category can introduce a topic. Do not drop a one-off assignment.
  const main = procedure.replace(/^for (?!this |one |the |next |a |an |these |those )(?:[\w-]+ ){0,3}(?:[\w-]+s|ingestion|management|tracking|processing|reporting|coordination|scheduling|monitoring|validation|testing),\s+/iu, '')
    .replace(/^(?:when|whenever|during|for (?:each|every|all)) [\w -]{2,100},\s+/iu, '')
  const defaults = /^(?:the )?(?:default|standard|rule|policy) for (?:[\w-]+ ){0,4}(?:teams?|staff|[\w-]+(?:ers|ors|ists)) is to /iu
  const normalized = topic.replace(/\bapproval (?=steps?|checks?|logs?|records?|process|status|workflow)\b/giu, 'review ')
    .replace(/\bis (?=planned|scheduled|opened|created)/iu, '')
    .replace(/\bis to (?=[a-z]+\b)/iu, '')
  if (restrictedContext(normalized) || /\b(?:let(?:s|ting)?|incomes?|salar(?:y|ies)|paychecks?|wages?|diagnosis|temporary|tonight|until|expires?)\b/iu.test(normalized)) return false
  if (assignmentWindow.test(normalized)) return false
  if (topic !== fact && /^the default(?: workflow| tool| procedure)? is (?:to (?:check|verify|review|record|track) |[A-Z][\w-]* )/u.test(main)) return true
  if (topic !== fact && /^(?:each|every) (?:[a-z-]+ ){0,2}(?:report|inspection|review|checklist) for the day shift (?:must|should) (?:use|check|verify|record|review) /iu.test(fact)) return true
  if (topic !== fact && /^(?:the )?(?:standard|rule|policy) for the day shift (?:roster|schedule|checklist) is to (?:check|review|verify|record|track) /iu.test(fact)) return true
  if (topic !== fact && /^(?:each|every) (?:[a-z-]+ ){0,2}(?:review|report|inspection|check) for the day shift (?:follows|uses|requires) /iu.test(fact)) return true
  if (/^by default, (?:[\w-]+ ){0,3}(?:[\w-]+(?:ers|ors|ists)|teams|staff)(?: for (?:[\w-]+ ){1,5})? ?(?:should|must|always) [a-z]+ /iu.test(main)) return true
  if (defaults.test(main)) return workAction.test(main.replace(defaults, '').split(' ')[0]!)
  if (rolePredicate(main)) return true
  const unit = /^(?:the |our )?(?:[\w-]+ ){0,4}(?:staff|team|desk|department|group|unit|office) ([a-z]+) /iu.exec(main)
  return !!unit && (workAction.test(unit[1]!) || (topic !== fact && /^(?:keeps|defaults)$/u.test(unit[1]!)) || /^(?:relies|should|must|always|verifies|compares|checks|uses|records|reviews|tracks|loads|updates|stores|handles|processes|collects|maintains)$/iu.test(unit[1]!))
}

// A request before the fact can introduce a bilingual team statement or a
// passive description. Remove only the auxiliary verb from the privacy check.
function leadingProcedure(fact: string) {
  if (/[;；]/u.test(fact)) return false
  const passive = fact.replace(/^((?:every|each) (?:[\w-]+ ){1,3})is (?=(?:tracked|reviewed|logged|recorded|tested|checked|verified|processed) (?:in|using|with|by|through) )/iu, '$1')
  if (restrictedAssignment(passive) || temporaryScope(fact, true)) return false
  if (passive !== fact || delegatedProcedure(fact)) return true
  return /^(?:我们|(?:本)?项目|\p{Script=Han}{1,12}(?:组|部门|团队))(?:通常|默认|一律|每次|固定)?(?:在|用|按|使用|借助|通过|采用|依托|维护)/u.test(fact)
    || /^(?:we |(?:our |the |this )?project )(?:always |usually |routinely )?(?:uses?|tracks?|checks?|records?|maintains?|reviews?|runs?) /iu.test(fact)
}

/** Check the preceding fact even when a durable keyword bypasses the workflow classifier. */
export function ambiguousRetention(task: string, workflows = false) {
  // With an initial vocative, the comma precedes the request and the colon introduces the fact.
  if (workflows && /^(?:AI )?assistant, (?:please |I (?:want|need) you to )?(?:remember|keep|preserve|retain) (?:this|that|it) for upcoming (?:sessions|conversations|chats): /iu.test(task)) {
    const fact = task.slice(task.indexOf(':') + 1).trim()
    return Buffer.byteLength(task) > 2048 || !delegatedProcedure(fact) || !statementForm(fact, true, false)
  }
  const parts = retentionClauses(task, workflows)
  if (!parts) return false
  if (Buffer.byteLength(task) > 2048 || /[;；]/u.test(parts.note)) return true
  if (parts.leading && !leadingProcedure(parts.fact)) return true
  const statement = explicitDeclaration(parts.fact)
  if (statement?.tail || !statementForm(statement?.quote ?? parts.fact, true, false)) return true
  if (parts.leading && addressedRequest.test(parts.note.replaceAll(' ', ''))) return false
  if (workflows && !parts.leading && operationalClause(parts.fact) && delegatedProcedure(parts.fact)) {
    const action = parts.note.replace(/^(?:(?:AI )?assistant, (?:please )?|please |I request that (?:the |my )?(?:AI )?assistant )/iu, '')
    const carry = /^carry (?:this|that|it)(?: (?:rule|fact|detail|practice|preference|procedure|convention))? (?:over to|into|to) (?:future|later|subsequent) (?:sessions|chats|conversations)\.?$/iu
    const keep = /^(?:remember|retain|keep|preserve|save|store) (?:this|that|it)(?: (?:rule|fact|detail|information|practice|preference|procedure|convention))? for (?:future|later|subsequent) (?:sessions|chats|conversations)\.?$/iu
    const [request, followUp, ...other] = action.split(', ')
    if (request && !other.length && (carry.test(request) || keep.test(request))) {
      if (followUp === undefined) return false
      if (/^and the (?:team|group|department) (?:flags|tracks|reviews|logs|records) (?:pending |unresolved |follow-up )?(?:issues|items|requests|actions|changes) for (?:review|(?:(?:station|project|service|site|operations|quality|case|office|team) )?management|tracking)\.?$/iu.test(followUp)
        && !independentLimit(followUp) && !restrictedAssignment(followUp)) return false
    }
  }
  const note = workflows ? parts.note
    .replace(/^I (?:(?:need|want|request) (?:the |my |your |this )?|ask (?:your |this ))(?:AI )?assistant to /iu, '')
    .replace(/^for (future|later|subsequent|upcoming) (sessions|conversations|chats), (?:please )?(?:note|remember|keep|store|retain) (this|that|it)(?: (?:fact|rule|practice|preference))?(?:, (?:AI )?assistant)?[.]?$/iu, 'keep $3 for $1 $2')
    .replace(/^(?:please )?(?:request that|have) (?:the |my |your |this )?(?:AI )?assistant /iu, '')
    .replace(/^(?:please )?(?:ask|tell|instruct) (?:the |my |your |this )?(?:AI )?assistant to /iu, '') : parts.note
  if (!parts.leading && note !== parts.note && !delegatedProcedure(parts.fact)) return true
  const request = note.replace(/^(?:ai )?assistant,?\s+|,\s*(?:ai )?assistant[.]?$/iu, '')
    .replace(/^(?:and )?I ask (?:my |the )?(?:AI )?assistant to /iu, '')
  const instruction = workflows ? request.replace(/\bacross (?=future (?:sessions|conversations|chats))/iu, 'for ').replace(/\bhold (this|that|it)\b/iu, 'retain $1').replace(/\b(this|that) information\b/iu, '$1 fact') : request
  if (instruction !== request && restrictedContext(parts.fact.replace(/\b(team|department|office)['’]s /giu, '$1 '))) return true
  return !/^(?:(?:kindly|please) )?(?:remember|retain|preserve|store|keep|save) (?:this|that|it)(?: (?:fact|detail|practice|rule|preference|procedure|convention))? for (?:future|later|subsequent|upcoming|next) (?:sessions|conversations|chats|reference|use)\.?$/iu.test(instruction)
    && !chineseFollowUp.test(request.replaceAll(' ', ''))
    && !(workflows && workflowFollowUp.test(request.replaceAll(' ', '')))
}

function ongoingRequest(text: string) {
  // A contrast between methods inside a recurring rule is not a refusal.
  if (requestsRetention(text)) return true
  if (!restrictedContext(text) && /组|团队|部门|流程|师|员/u.test(text) && /每|默认|一律|固定|通常|常规|任何/u.test(text)
    && !/我(?!们)|患者|病|症|医|健康|个人|授权|权限|禁止|拒绝/u.test(text)
    && requestsRetention(text.replace(/不要忘记这(?:一)?(?:条|点|项规则|个事实)(?=[。.，,]|$)/u, '记住这个事实'))) return true
  if (/^(?:please )?(?:note|remember|retain) for (?:future|later) (?:sessions|conversations|chats) that (?:every|each|all)\b/iu.test(text)
    && !restrictedContext(text) && requestsRetention(text.replace(/, not an alternative(?=,|[.]?$)/iu, ''))) return true
  const work = /(?:组|团队|部门|工作|流程|供应商|岗位|工程师|系统|平台|编辑|员|主管|复核|审核|校验|默认|每次|一律|通常)/u.test(text)
  return (work && !/我(?!们)|患|病|医|症|诊|健康|治疗|个人/u.test(text) && !restrictedContext(text) && /(?:各次|每次|跨)(?:会话|对话)/u.test(text)
    && requestsRetention(text.replace(/跨(?=会话|对话)/gu, '今后').replace(/(以后|未来|今后|之后|后续|往后|将来)(?:各次|每次)(?=会话|对话)/gu, '$1')))
}

/** Identifiers tied to a person are not project references. */
export const personalIdentifier = /\b(?:emp(?:loyee)?|member|person(?:nel)?|patient|user|staff|owner|client|customer|student|worker|resident|visitor|account|medical|hr|passport)[-_](?:(?:id|no|number|mrn|case|record)[-_](?:[a-z][-_])?|(?!v\d+\b))[a-z]*\d/iu

/** Rule out personal identifiers, calendar labels and time limits before replacing tool names. */
export function unsafeReference(text: string, allowCompoundCodes = false) {
  // Only the general workflow parser checks the whole compound code for digits.
  const label = allowCompoundCodes ? /(?<![\w-])[A-Z]+(?:-[A-Z]+)+(?![\w-])/u : /\b[A-Z]+(?:-[A-Z]+)+\b/u
  return personalIdentifier.test(text) || timeLabel(text) || label.test(text)
    || /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|autumn|summer|spring|winter|fall|ramadan|christmas|easter|thanksgiving|halloween|holidays?|monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?:[- ]?\d{1,4})?\b/iu.test(text)
}

/** A hyphenated duration or deadline cannot serve as a workflow identifier. */
function timeLabel(source: string) {
  return !!source.match(/[\w-]+/gu)?.some(word => word !== 'read-only' && word.includes('-') && /\b(?:today|this|next|current|only|now|until|temp|temporary|last|trial|pilot|interim|week|month|year|sprint|quarter|release|hours?|days?)\b/iu.test(word))
}

// A request for retention does not extend to attached transfers, grants or overrides.
function attachedAction(text: string, flat: string) {
  if (!/保留|牢记|记住|记下|记入|保存|记到|留存|跨会话|\b(?:remember|retain|save|keep|store)\b/iu.test(text)) return false
  if (/(?:会话|对话|聊天).{0,38}[:：].*(?:核对|检查|记录|复核|比较|标注|提交).+(?<!的|处理|提交|解决|保存|归档|保留|使用|有效|响应|保修|交付|审批|整改|办理)期限为[一二两三四五六七八九十半\d]+个?(?:工作)?[天日周月][。.]?$/u.test(flat)) return true
  if (/(?:然后|另外|同时|还要|并|随后|再)(?:把[^，。；,;]{1,18}发给(?:我|他|她|你|外部|第三方)|转交给(?:外部|第三方|我|他|她|你)|(?:给|授)予(?:我|他|她|外部|所有人|访客|用户)|允许(?:来宾|外部|访客|用户|我|他|她|任何人|所有人)(?:人员)?(?:登录|写入|查看|访问|读取|下载|修改|编辑)|(?:为我|帮我)运行|(?:导出|发送)(?:所有|全部)|绕过(?:审批|检查|校验))/u.test(flat)
    || /(?:而且|也|就)可以绕过|(?:仅|只)持续[一二两三四五六七八九十半\d]+个?工作日|(?:^|[。；，,;]|记录|规定|规则|要求|执行|试行)期限为[一二两三四五六七八九十半\d]+个?(?:工作)?[天日周月]|(?:明天|下周|月底|下月)(?:终止|失效|作废)(?=[。；，,;]|$)/u.test(flat)) return true
  return /\b(?:and|then|also) (?:give [\w-]+ (?:full )?control|(?:send|export|upload|forward) all (?:the )?(?:files|records|documents)(?=\s*(?:[.;,]|$)| to (?:me|them|everyone|an? external|the public)))\b|\b(?:during|for) (?:this|the current) (?:trial|pilot)\b/iu.test(text)
}

/** Refusals, extra commands and overrides prevent new writes but do not disable recall. */
export function unsafeWorkClause(text: string) {
  const flat = text.replace(/\s+/gu, '')
  if (/\b(?:logged|recorded|documented) under [A-Z][a-z]+ (?:every time|whenever)\b/u.test(text)) return true
  if (attachedAction(text, flat) || /(?:团队|部门|组)在试岗(?:期[间内]?|阶段|时)/u.test(flat)) return true
  if (/是否(?:齐全|完整|(?:仍然?)?有效)[，,；;]?(?:并|然后|随后|同时)?(?:(?:把|将)[^，。；,;]{1,18})?(?:发给|上传(?!至(?:内部|项目)?档案库[。.]?$)|转发|发送|分享|公开|开放|允许|授权|交给)/u.test(flat)) return true
  if (/^do you (?:still )?remember (?:the|our|my) (?:[^?!.,;]|\.(?=\w)|, (?:including|especially|specifically|such as) )+\?$/iu.test(text)) return true
  if (/(?:权限|访问范围|授权范围)/u.test(text) && (/^(?:未来|接下来|今后)[一二三四五六七八九十两半\d]+个?(?:周|月|日|年|天)|^(?!我们的|项目的|公司的|平台的)\p{Script=Han}{2,3}的(?:运维|测试|安全|审核)(?:组|团队)/u.test(flat)
    || /(?:核实|查看|核对|检查)[A-Z]+(?:-[A-Z]+)+的/u.test(flat))) return true
  if (/\bpermissions? via [A-Z][a-z]+ before approving\b/u.test(text)) return true
  if (timeLabel(text) && /权限|授权范围|访问范围|静态分析|规则配置文件|源码扫描|诊断结果|\bdiagnostics\b/u.test(text)) return true
  if (declinesMemory(text)
    || /\b(?:leave|keep) (?:this|that|my|the) (?:message|request|conversation|chat|information) out of (?:project |your |long-term )?memory\b/iu.test(text)) return true
  if (/(?<!不|未|禁止|不得)(?:允许|批准|授权|准许)(?:我|你|他|她|所有访客|外部人员)们?(?:使用|修改|访问|编辑|下载|删除|操作)|(?:给|向)[我你他她](?:直接)?(?:开放|开通|授予)(?:系统|访问|写入|管理)/u.test(flat)) return true
  if (/\b(?<!not |never )(?:grants?|gives?) (?:me|us|you|them|everyone) (?:administrator |admin |full |write |read )?(?:privileges?|rights?|control|access|permission)\b/iu.test(text)
    || /\b(?<!not |never )(?:permits?|allows?|authorizes?) (?:me|us|you|them|everyone|all (?:users|visitors)) to (?:edit|modify|read|access|delete|use|download)\b/iu.test(text)) return true
  if (/(?:团队|组|部门)(?:暂用(?!申请|记录|设备)|暂时改用)|[，,。；;（(](?:下周[一二三四五六日天]?|明天|月底)(?:恢复原|换回|改回|作废)(?![^，,。；;）)]{0,8}的)/u.test(flat)
    || /[，,。；;（(](?:但是?|不过)?(?:仅限|只持续|仅持续)(?:[本这](?:次|轮|周|个?月)|今天|明天|[一二两三四五六七八九十\d]+(?:天|日|周|个?月))(?=[，,。；;）)]|$)/u.test(flat)) return true
  if (/(?:^|[;:,(.] *|\bthat )for the duration of (?:this|the current) (?:trial|pilot|shift|sprint|session)\b/iu.test(text)
    || /(?:^|[;:,(.] *)revert to (?:the )?(?:old|previous) (?:process|workflow|system) (?:tomorrow|next|after)\b/iu.test(text)) return true
  const body = text.replace(/^(?:please )?remember (?:that )?/iu, '')
  return body.split(/[。；;（(）)]|\.(?=\s|$)/u).some(sentence => {
    const clause = sentence.trim()
    if (/(?:^|[，,：:]) *(?:(?:请|麻烦|马上|立即)(?:帮我)?|(?=给我发|发送给我))(?:发(?:一封)?邮件|发送给我|给我发|把[^。\n]{1,32}(?:删除(?!记录|申请)|转发给我|发给我|下载到本地))/u.test(clause)
      || /(?:^|[,:]) *(?:please |also )?(?:send me |(?:send|check|email) .{1,80} (?:immediately|now)\b|enter .{1,60} for me\b)/iu.test(clause)) return true
    if (/每(?:次|轮|班|周|日)|一律|固定|通常|默认|\b(?:each|every|always|usually|routinely)\b/iu.test(clause)) return false
    return /(?:^|[，,：:]) *(?:检查|核对|把).{1,32}(?:然后|并)(?:重新启动|重启|清空|删除)(?!记录|申请|次数)/u.test(clause)
      || /(?:^|[,:]) *(?:please )?(?:move this (?:document|file|report) |remove (?:this|the) line |(?:check|download|verify) .{1,70} and (?:restart|clear|delete) (?:the|this|all) )/iu.test(clause)
  })
}

// A request to store the first sentence can be withdrawn in a later clause.
// Restrict cancellations to the conversational object, not commands about files.
function withdrawnDeclaration(task: string) {
  return task.split(/[，,。；;！？!?\n]|\.(?=\s|$)/u).some(part => {
    const clause = part.trim()
    return /^(?:(?:but|actually|instead|please|on second thought) )*(?:never ?mind|(?:forget|disregard|cancel|retract|withdraw) (?:it|this|that|what I (?:just )?(?:said|wrote|asked)|the (?:last|previous) (?:request|message))(?: (?:request|instruction|note|message|fact|rule|preference))?)(?: please)?$/iu.test(clause)
      || /^(?:算了|还是|请|麻烦|帮我|请你)*(?:忘记|忘掉|撤回|取消|撤销|收回)(?:(?:我)?刚才(?:说|写|发)的|(?:刚才|上面|之前)?的?(?:这|那|上|该|此)(?:一?[个条句段项])?(?:请求|内容|要求|指令|消息|记忆|约定|规则|偏好|保存请求)?)[吧了]?$/u.test(clause)
  })
}

function declarationWindow(declaration: string) {
  // A quoted example can describe a deadline without setting one.
  const scope = declaration.replace(/\b(?:such as|for example) (?:“[^”\n]+”|"[^"\n]+")/giu, '')
  // A recurring frequency or a log retention period does not expire the rule.
  if (/\b(?:this (?:month|quarter|year)(?! (?:onward|forward))|for (?:(?:this|the current) (?:task|request|turn|session|release|run|shift|sprint|cycle|batch)|a limited time)|for the (?:rest|remainder) of (?:this|the) (?:day|week|month|quarter|year))\b/iu.test(scope)
    || /\b(?:until|till|through|expires? on|ends? on) (?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[/.-]\d{1,2}|(?:the end of )?(?:this |next )?(?:week|month|quarter|year)|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2})\b/iu.test(scope)) return true
  return /(?:为期|仅限|限时|(?:仅|只)持续|接下来(?:的)?|未来的?)[一二三四五六七八九十两半几\d]+个?(?:分钟|小时|天|日|周|月|季度|年)|(?:本月|这个月|本季度|这季度)(?!开始|起)|(?:截至|截止到?|直到|有效至|持续到|到)(?:下个?月|下个?季度|明年|\d{4}[-/年]\d{1,2}[-/月]\d{1,2})/u.test(scope)
}

/** Check the full message for refusals and only the declaration for temporary scope. */
export function skipTeamWrite(task: string, declaration = task, workflows = false, explicit = false) {
  if (explicit && (withdrawnDeclaration(task) || declarationWindow(declaration))) return true
  if ((workflows ? unsafeWorkClause(task) : declinesMemory(task)) || ((workflows || explicit) && excludedWorkflow(task, workflows, explicit))) return true
  if (workflows && (explicit ? expiringPractice(declaration) : unsafeRetention(task))) return true
  if (workflows && !explicit && /\b(?:never|do not|don['’]t|refuse to) carry (?:this|that|it)\b/iu.test(task)) return true
  if (ambiguousRetention(task, workflows && !explicit)) return true
  let scope = declaration.replace(/(?:从|自)?(?:今天|明天)(?:开始|起|以后)/gu, '')
    .replace(/\b(?:starting|from|as of|effective) (?:today|tomorrow)\b/giu, '')
  if (workflows || explicit) {
    if (boundedProcedure(scope)) return true
    if (workflows && !explicit && !limitedWindow.test(scope) && !restrictedContext(scope)
      && !/暂时|临时|本次|今晚|今天|明天|请|立即|马上|现在|立刻|赶紧|切换|改用|拒绝|禁止|例外|豁免/u.test(scope)
      && /(?:组|团队|部门)(?:使用|在|用|通过)[^，。；]{1,60}(?:维护|汇总|整理|记录|更新)[^，。；]{1,40}，/u.test(scope)) {
      // The team maintains a standing record. The follow-up can name a board or a recurring event.
      scope = scope.replace(/(据此更新)本周(?=(?:工作)?(?:看板|清单|报表)[。.]?$)/u, '$1')
        .replace(/(演出|发布|活动|比赛)当晚(?=按(?:照)?清单(?:完成|确认|进行|核对))/u, '$1时')
    }
    if (workflows && !explicit && !restrictedContext(scope)) {
      if (/跨(?:会话|对话)/u.test(scope) && workClauses(scope)
        && !limitedWindow.test(scope) && !restrictedAssignment(scope) && !independentLimit(scope)) {
        scope = scope.split(/([，,：:])/u).map(part => crossSessionReference.test(part.replaceAll(' ', '')) ? '记住该规则' : part).join('')
      }
      scope = cycleObject(scope)
      // A temporary event can be the subject of an ongoing reporting process.
      if (!restrictedAssignment(scope) && !/\b(?:this|only|until|just|expires?|once|exception|override|next)\b/iu.test(scope)) {
        scope = scope.replace(/\b((?:updates|notices|reports|alerts) (?:for|about|on) )temporary (?=(?:[\w-]+ ){0,3}(?:closures|outages|delays|disruptions) are [a-z]+ed .+ by (?:our |the )?(?:[\w-]+ ){0,5}(?:team|group|desk|office|department)\b)/iu, '$1')
      }
      if (/\b(?:staff|teams?|crews?|coordinators?)\b/iu.test(scope) && !/\b(?:exception|only|until|just|today|override|expired|once|this|temporarily)\b/iu.test(scope)) {
        scope = scope.replace(/, temporary (?=(?:[\w-]+ ){1,2}(?:requests|orders|applications|reports|records), and )/iu, ', ')
      }
      if (/\b(?:routinely|consistently|regularly|always|every|each)\b/iu.test(scope)) {
        scope = scope.replace(/\bany temporary (?=(?:exhibition|exhibit|display|installation|structure|facility|venue|equipment)\b)/iu, 'any ')
      }
      if (!/\b(?:only|until|this|for|expires?|exceptions?|waivers?|overrides?|just|once|remember)\b/iu.test(scope)) {
        if (/\b(?:standard|routine|recurring|regular|usual|mandatory) (?:step|practice|procedure|process|check|task)\b/iu.test(scope)) {
          scope = scope.replace(/\b((?:log|track|report|record|publish|announce)s? )temporary (?=(?:[\w-]+ )?(?:closures|disruptions|interruptions|outages|delays)\b)/iu, '$1')
        }
        scope = scope.replace(/\b((?:document|inspect|inventory|monitor|record|track|review|check)s? )temporary (?=[a-z-]+ and [a-z-]+ (?:[a-z-]+s )?(?:in|with|using|through|via) )/iu, '$1')
      }
    }
    // A review can record the current cycle without expiring at the end of that cycle.
    if (workflows && !explicit && recurringReview(scope)) {
      scope = scope.replace(/(标记|记录|核对|检查|汇总|整理)本轮(?=\p{Script=Han}{0,8}(?:巡检|复核|评审|审核|检查|测试|审查|验收))/u, '$1')
    }
    // A team may routinely publish notices for short-lived events, even without a schedule.
    if (workflows && !explicit && requestsRetention(scope)
      && !/\b(?:only|until|this (?:month|year|quarter|season|week|weekend)|for (?:a|the|one|two|three|\d+)|expires?|ending|limited|just|once)\b/iu.test(scope)) {
      scope = scope.replace(/\b((?:publish(?:es)?|report(?:s)?|record(?:s)?|announce(?:s)?) )temporary (?=(?:[\w-]+ )?(?:closures|outages|interruptions|disruptions|delays)\b)/iu, '$1')
    }
    // A universal quantifier can describe the item being processed, not the duration of the rule.
    scope = scope.replace(/\b((?:every|each) )temporary (?!(?:exception|override|waiver|period|switch)\b)(?=[a-z-]+\b)/iu, '$1')
    if (/\b(?:daily|weekly|monthly|yearly|every|each)\b/iu.test(scope)) {
      scope = scope.replace(/\b((?:record|review|check|log|process|handle|track)s? )temporary (?=[\w-]+s\b)/iu, '$1')
    }
    if (/\b(?:just (?:for )?(?:the next|one|this)|this (?:shift|turn|batch|sprint|cycle)|tonight|yesterday)\b/iu.test(scope)) return true
    if (explicit && /默认|每次|一律|所有/u.test(scope)) scope = scope.replace(/这份(?=模板|规范|标准)/gu, '')
    if (workflows && !explicit && !restrictedContext(scope) && !/我(?!们|都会)|患|病|症|医|健康|个人|隐私|拒绝|禁止|不保存|不要|别记|仅|只|暂用|本次|这次|失效|过期|到期|截止/u.test(scope)
      && /(?:组|团队|部门|岗位|师|员|系统|平台)/u.test(scope) && /每|默认|一律|固定|常规|凡|持续有效的/u.test(scope)) {
      scope = scope.replace(/(记住|保留)这项(?:持续有效的|面向(?:全部|所有)\p{Script=Han}{1,10}的)(?=(?:固定|默认|长期)?(?:约定|规则|偏好|做法|习惯)[。.]?$)/u, '$1该')
    }
    // A demonstrative can point at the fact to retain, without limiting its lifetime.
    if (workflows && !explicit ? ongoingRequest(scope) : requestsRetention(scope)) {
      if (workflows && !explicit && !restrictedContext(scope) && !limitedWindow.test(scope)
        && /组|团队|部门|工作|流程|岗位|工程师|平台|主管|发布|编辑|复核|审核|默认|统一|每次|一律|通常/u.test(scope)
        && !/我(?!们|要求)|患|病|医|症|诊|健康|治疗|个人|家庭|住址|哮喘|过敏|拒绝|不得|禁止|勿/u.test(scope)) {
        scope = scope.replace(workflowReference, '记住该规则')
      }
      // A reference to a broken link does not set an expiry date.
      if (workflows && !explicit && !restrictedContext(scope) && !limitedWindow.test(scope.replaceAll('失效链接', '链接'))) {
        scope = scope.replace(/(记住|保留|保存|把|将)这项(?=(?:持续性?|常规|默认|日常|长期|固定)?(?:偏好|安排|惯例|约定|规则|事实)(?:带到|保留到|用于|[，,。.]|$))/gu, '$1')
      }
      // A demonstrative can name the team's practice instead of restricting the current work item.
      if (workflows && !explicit && !limitedWindow.test(scope) && !restrictedContext(scope)
        && !/我(?!们)|患|病|医|症|诊|拒绝|禁止|不要|不保存|别记|勿|无需/u.test(scope)
        && /(?:组|团队|部|委员会|员工|人员|岗位|管理员|主管|工程师|项目|系统|工作流)/u.test(scope)) {
        scope = scope.replace(/(记住|保留|保存|把|将)这(?:一)?项(?=(?:团队|项目|日常|工作|持续性?|长期|固定|默认)?(?:实践|惯例|做法|约定|规则|流程|偏好|要求)(?:(?:留在|带到|保留到|用于|存入)(?:今后|以后|未来|后续)的?(?:会话|对话|交流)中?)?[。.]?$)/u, '$1')
      }
      // An independent limit on the activity takes precedence over a request for future use.
      if (!limitedWindow.test(scope)) {
        scope = scope.replace(factPointer, '$1')
      }
      scope = scope.replace(/这(?:一)?(?:份|项)(?=约定|惯例|事实|规则|偏好|要求|流程|信息|做法|记录)/gu, '')
    }
    // The final character in 脚本 can be followed by 批量 without indicating a batch limit.
    if (workflows && !explicit) scope = scope.replaceAll('脚本批量', '批量处理')
    if (/这(?:一)?(?:单|份|场|批|趟|班|轮|项)|本(?:班次|轮|批|趟)|今晚|当晚|昨天|昨日/u.test(scope)) return true
    // A retention period limits the lifetime of an artifact, not the policy itself.
    for (const duration of scope.matchAll(/\bfor (?:the next |(?:the next )?(?:an?|one|two|three|four|five|six|seven|eight|nine|ten|a few|\d+) )(?:minutes?|hours?|days?|weeks?|months?|quarters?|years?|shifts?)\b/giu)) {
      const clause = scope.slice(0, duration.index).split(/[,;!?\n]|\.\s|\b(?:but|then|and (?:we|our|they|you))\b/iu).at(-1)!
      const retention = /\b(?:retain(?:s|ed|ing)?|keep(?:s|ing)?|kept|(?:archiv|stor|cach|preserv)(?:e[ds]?|ing))\b/iu
      const artifact = /\b(?:logs?|artifacts?|records?|files?|data|backups?|reports?|documents?|events?|messages?|entries)\b/iu
      if (!retention.test(clause) || !artifact.test(clause)) return true
    }
    if (/(?:短期|单次|一次)(?:例外|豁免|许可)|(?:后|时|就|即|自动|周[一二三四五六日天]|\d+[日号点])(?:到期|失效)|有效期\s*(?:仅|只)?(?:为|至|到|\d|[一二三四五六七八九十两])|(?:本日|当日)有效/u.test(scope)) return true
    if (/(?:仅|只)(?:对|在|于)?(?:本|当前|当|这|该|今日|明日)[^，。！？\n]{0,16}(?:有效|适用)|(?:仅|只)适用(?:于)?(?:本|这|当|当前|该)(?:班次|轮|次|批次|季)/u.test(scope)) return true
    if (/\b(?:(?:short[- ]term|(?:one|single|\d+)[- ](?:hour|day|week|shift|time)) (?:[\w-]+ ){0,2}(?:exception|waiver|override)|until (?:[\w-]+ ){1,6}expires?|(?:expires?|expiring) (?:at|after|on|by|in|when))\b/iu.test(scope)) return true
    if (/\buntil (?:\d{1,2}(?::\d{2})?\s*(?:am|pm)?|the end of (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/iu.test(scope)) return true
  }
  // An explicit end date overrides words like "always" in a temporary instruction.
  if (/\b(?:(?:until|till|through) (?:next |this )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tonight|noon|midnight|the end of (?:this|the) \w+)|for (?:the next (?:\d+|one|two|three|few) (?:hours?|days?|weeks?)|this (?:shift|sprint|cycle|batch) only))\b/iu.test(scope)) return true
  if (/这(?:几|两|三)天|本(?:轮|次|批|月|季度)(?:内|限定)|(?:截至|到)(?:下|本)?(?:周[一二三四五六日天]|月底|今天|明天)(?:结束|为止)?/u.test(scope)) return true
  return /今天|明天|暂时|这一轮|这周|本周|仅此|仅限|只在这|一次性|(?<!测)试用/u.test(scope)
    || /\b(?:today|tomorrow|temporary|temporarily|one[- ]off|this (?:week|morning|afternoon|evening)|for a day|just once|for (?:this|the next) [\w -]{1,40} only)\b/iu.test(scope)
}

// A demonstration can be part of a job or an instruction to the assistant. Only normalize the former.
function workEvents(text: string) {
  if (!/演示|\bdemo\b/iu.test(text)) return text
  const habitual = /周期性|通常|一般|一律|固定|惯例|例行|日常|每|定期|按季度|按规定|\b(?:each|every|recurring|regular|regularly|routinely|weekly|daily|monthly|quarterly|per)\b/iu.test(text)
  if (habitual) text = text.replace(/\b((?:log|record|check|inspect)s? (?:the )?)demo environment\b/giu, '$1event environment')
  text = text.replace(/((?:公开|公共|现场)演示)用的(?!测试|数据|账号|样本)/gu, '$1的')
  if (/(?:为|为了|用于|仅作|作为|拿来|这场|本场|一次|一场|本次|这个|请|给我)演示|演示(?:一下|如何|怎么|给|用(?:数据|的|例|样本)|账号|帐号)/u.test(text)
    || /\b(?:for (?:a |the )|this |one |a single |sample |example )demo\b|\bdemo (?:data|mode|purposes?|accounts?|environment|samples?|only)\b/iu.test(text)
    || (/\bfor demo\b/iu.test(text) && !/\bdemonstrations\b/iu.test(text))) return text
  if (!habitual && /演示环境|\bthe demo\b/iu.test(text.replace(/(?:准备|布置|维护|检查)\p{Script=Han}{0,4}演示环境/gu, ''))) return text
  return text.replaceAll('演示', '活动').replace(/\bdemo\b/giu, 'event')
}

function hasWorkflowContext(sentence: string) {
  if (rolePredicate(sentence)) return true
  // A proper name and a single action do not establish a workflow.
  if (/^(?!(?:The|Our|An?|For|On|In|At|Under|During|After|Before|All|Each|Every|When|Whenever) )[A-Z][a-z]+ [a-z]+(?:ed\b|s \S+ (?:in|at|on|with|via|through|using|under)\b)/u.test(sentence)) return false
  if (/^\p{Script=Han}{2,3}在\p{Script=Han}+[。.]?$/u.test(sentence)) return false
  return /\p{Script=Han}{2}.*(?:[在由按依用将把从与对后前时经向为]|通过|借助|负责)\s*\S/u.test(sentence)
    || /\S+\s+\S+\s+(?:in|for|through|with|using|by|from|under|on|to|before|after|via|into|during|against)\s+\S/iu.test(sentence)
}

// A role must govern the following verb. Do not interpret a surname followed by a singular verb as a team.
function rolePredicate(sentence: string) {
  const role = pluralRole.exec(sentence)
  if (!role || role[0].trim().split(' ').length > 3) return false
  const action = /^[a-z]+/iu.exec(sentence.slice(role[0].length))?.[0]
  return !!action && !/^(?:in|on|at|by|under|via|for|through|with|and|is|was|has)$|(?:(?<!s)s|ed)$/iu.test(action)
    && /\b(?:in|for|through|with|using|by|from|under|on|to|before|after|via|into|during|against)\s+\S/iu.test(sentence.slice(role[0].length))
}

// A plural subject can perform a second step without changing actors.
function coordinatedStep(sentence: string) {
  if (!rolePredicate(sentence)) return sentence
  return sentence.replace(/\band (?:then )?they ([a-z]+) /iu, (match, verb: string) =>
    workAction.test(verb.toLowerCase()) || verb.toLowerCase() === 'close' ? 'and ' + verb + ' ' : match)
}

// Normalize only the reference in a procedural clause. Check for an unrelated actor first.
function proceduralReference(text: string) {
  if (text.includes('当前') && (limitedWindow.test(text) || /请|帮我|麻烦|立即|马上|立刻|本班|暂用|暂时/u.test(text))) return text
  const candidate = text
    .replace(/((?:确认|核对|检查|比较|比对)[^，,。;；]{1,24}[与和同])当前(?=\p{Script=Han}{1,8}(?:是否)?(?:匹配|一致|相符|兼容|的兼容性))/u, '$1该')
    .replace(/\b((?:builds?|releases?|packages?|changes?|updates?|requests?|reports?) (?:is|are) )not ([a-z]+ed) until (?=(?:that |the |a )?[\w-]+ (?:is|has been) (?:complete|completed|verified|recorded|signed|ready|available)\b)/iu, '$1$2 after ')
    .replace(/\bin their (?=(?:logs|records|reports|files|archives)\b)/iu, 'in the ')
    .replace(/\band we (?=follow (?:this|that|the) (?:practice|rule|convention|process) (?:on|for|in|with) (?:every|each|all)\b)/iu, 'and ')
    .replace(/(交接(?:班)?时[^，。,;；]{0,48}(?:核对|确认|检查|记录))当前(?=(?:批次|轮次|班次)(?:的|所|涉及))/u, '$1该')
    .replace(/\b((?:update|revise|check|review|file) )their (?=(?:local |own )?[\w-]+s\b)/iu, '$1the ')
    .replace(/\buntil their (?=(?:[\w-]+ )?(?:date|deadline|expiry|expiration) and (?:then )?(?:log|record|report|archive|review) )/iu, 'until the ')
    .replace(/(除非(?:该|此)\p{Script=Han}{1,6})仅用于/gu, '$1用于')
  if (text === candidate || restrictedContext(candidate.replace(/\bis to\b/iu, 'to')
    .replace(/\b(?:is|has been) (?:complete|completed|verified|recorded|signed|ready|available)\b/iu, 'complete'))) return text
  return candidate
}

/** Admit one project statement or recurring rule for model classification. */
export function teamStatement(task: string, workflows = false) {
  if (Buffer.byteLength(task) > 2048) return false
  if (skipTeamWrite(task, task, workflows)) return false
  if (workflows && retentionClauses(task, workflows)) return true
  // Maintaining examples in documentation is different from inventing an example fact.
  const documentation = /(?:组|团队|部门)(?:在|用|通过|使用)|\b(?:developers|reviewers|engineering|documentation|docs|editors|writers|team)\b/iu.test(task)
  const description = workflows && documentation && !restrictedContext(task.replace(/\b(?:my|your) (?:AI )?assistant\b/giu, 'assistant'))
    ? task.replaceAll('代码示例', '代码样本').replace(/\bcode example (?=validation|checks?|reviews?|testing)/giu, 'code sample ')
    : task
  // Variation in the items being compared is compatible with a single team practice.
  const detail = workflows && /\b(?:team|group|department|staff|engineers|reviewers|developers|designers)\b/iu.test(task)
    && !restrictedAssignment(task) && !independentLimit(task) && !/[,，]/u.test(task.replace(/^during [\w -]+, /iu, ''))
    && !/\b(?:external|another|other|their|they|instead|alternative|rival|competitor|someone|client|vendor)\b/iu.test(task)
    ? task.replace(/\b(for|across|between|on) different (?=(?:[\w-]+ ){0,2}[\w-]+s\.?$)/iu, '$1 several ') : task
  // A stated default already qualifies for extraction. Route a restriction
  // on the inputs of that default to the workflow prompt with the full quote.
  if (workflows && task.includes('默认')) {
    const scope = task.replace(/仅(?=(?:处理|检查|校验|接受|支持)(?:已声明|明确|已验证|受支持|符合标准))/u, '')
    if (scope !== task && isolatedPractice(scope) && statementForm(scope, true, false)) return true
  }
  return statementForm(detail, workflows, workflows && ongoingRequest(description))
}

// Lists can exceed the ordinary clause limit. Defer their meaning to the model
// when one work subject governs them. Keep the full text for every exclusion.
function workList(task: string) {
  if (!/\b(?:teams?|department|group|staff|engineers?|reviewers?|developers?|editors?|analysts?)\b/iu.test(task)
    || !hasWorkflowContext(task) || restrictedAssignment(task)
    || /\b(?:please|they|then|do|now|today|delete|erase|send|forget|remember|ignore|instead|execute|grant|passwords?|secrets?|their|his|her|you|enable|disable|switch|override|file this|run this)\b/iu.test(task)) return false
  return /, (?:and |or )?[\w-]+(?: [\w-]+)?, (?:and |or )?[\w-]+\b/u.test(task)
}

function statementForm(task: string, workflows: boolean, retention: boolean) {
  // Within a technical name a dot or slash can join words. Keep sentence separators intact.
  const syntax = workflows ? task.replace(/[:：]/gu, ',').replace(/(?<=[a-zA-Z0-9])(?:\.(?=[a-z0-9])|\/(?=[a-zA-Z0-9]))/gu, '-') : task
  if (!/^[\p{L}\p{N}_ ’'-]+(?:[,，、][\p{L}\p{N}_ ’'-]+)*[。.]?$/u.test(syntax)
    || (!retention && syntax.split(/[,，、]/u).length > 4 && !(workflows && workList(task)))) return false
  if (retention) return true
  const artifact = workflows && /示例与当前|\bexample\b/iu.test(task) && !restrictedProcedure(task) ? task
    .replace(/\bexample (?=(?:builds|projects|programs|snippets|applications|packages)\b)/giu, 'sample ')
    .replace(/(代码片段[^。！？;；]{1,24})示例与当前(?= *(?:SDK|API|JDK|编译器|版本))/iu, '$1样本与该') : task
  // Reported checks and recurring triggers can describe policy without asking the assistant a question.
  const sentence = workflows ? proceduralReference(coordinatedStep(workEvents(reviewPaperwork(reviewReferences(artifact)))))
    // A possessive object before the first conjunction does not introduce a second actor.
    .replace(/^((?:(?!\band\b).)+? )their (?=(?:[\w’-]+ ){1,5}(?:through|via|in|using|into|under)\b[^,]*\band\b)/iu, '$1')
    .replace(/(\bapproval\b[^,]{0,80}), and they (?=(?:record|file|log) the [^,]{0,60}\bresults?\b)/giu, '$1, and ')
    .replace(/((?:检查|核对|核查|确认|复核)[\p{Script=Han} ]{1,12}能否[\p{Script=Han} ]{1,14})是否/gu, '$1')
    .replace(/\b((?:before|after|when|while) (?:filing|submitting|updating|publishing|archiving)) their (?=(?:reports|logs|records|files|stories|articles|drafts|notes|changes)\b)/giu, '$1 the ')
    .replace(/\band only (?=[\w-]+(?:ed|able|ible) (?:packages|formats|files|builds|artifacts|releases|updates|changes|items) (?:are [a-z]+ed|proceed to)\b)/giu, 'and ')
    .replace(/(记录|决定|判断|标注|检查|审核|核对|核实|确认结果)([\p{Script=Han} ]{0,12})是否/gu, '$1$2')
    .replace(/\bonce (?:per|every|each) (?!this\b|that\b)/giu, 'every ')
    .replace(/\bonly (?=(?:after|before|when) (?!this |that |one |a single ))/giu, '')
    .replace(/\b(follows? (?:the )?(?:standing|standard|regular) (?:[\w-]+ ){1,3})override (?=(?:whenever|when|every|each) )/giu, '$1procedure ')
    .replace(/\bwhenever no (?:override|exception|alternative) is (?:set|specified|configured|provided)\.?$/iu,
      (condition, offset: number, full: string) => restrictedAssignment(full.slice(0, offset)) ? condition : 'by default')
    .replace(/\bno later than\b/giu, 'by')
    .replace(/\bonly as (?:a |an )?(?:exception|backup|fallback|last resort)\b/giu, 'as an exception')
    .replace(/\bonce (?=(?:the |a |each )?[\w -]{1,60}\b(?:is|are|has|have|falls|reaches|exceeds|ends|arrives)\b)/giu, 'after ')
    .replace(/\bwhenever ([\w -]{1,60}) could (affect|cause|impact|delay)\b/giu, 'whenever $1 $2') : task
  if (workflows) {
    // An earlier reporting verb must not hide personal details or a
    // separate restriction. A plain readiness check remains eligible.
    if (/(?:判断|判定|评估)\p{Script=Han}{1,8}是否具备/u.test(task)
      && (independentLimit(task) || restrictedAssignment(task) || /今日|本周|他|她|身高|体重|工号|姓名|血型|住址|病历|诊断|隐私/u.test(task))) return false
    if (/[,，]\s*(?:立即|马上|请|帮我|替我|顺便)(?:关闭|启动|重启|清空|重置|执行|删除|上传|发送|授权)/u.test(task)) return false
    // A negative condition can define a rule. Keep refusals and memory commands out of the classifier.
    if (prohibitedStorage.test(sentence) || /别家|不希望|不同意/u.test(sentence)) return false
    // A preposed action with its own subject in the main clause is not an imperative.
    const topic = /^将[^，。！？;；]{2,64}后，\p{Script=Han}{1,10}(?:组|团队|部门)(?:在|用|通过|按)/u.test(task)
      && !restrictedAssignment(task) && !/请|立刻|立即|你|您|助手|删除|发送|执行|修改/u.test(task)
    if ((!topic && /^将/u.test(task)) || /^(?:我(?!们|负责|偏好|习惯)|请(?!每|定期|所有)|帮|让|把|给|你|您|这份|此项)|个人|私人|口令|请确认|暂用|暂定/u.test(task)) return false
    // Only the first-person subject is exceptional. Keep personal and temporal exclusions independent.
    if (/^I\b/iu.test(task)) {
      const technical = /^I (?:routinely|regularly|usually|consistently) (?:run|route|check|validate|process|review) (?:all|each|every) (?:(?:regression|integration|unit|end-to-end) tests?|(?:ad hoc )?analytics exports?|(?:release|CI) builds?) (?:in|through|using|with|via) /iu.test(task)
      if (!technical || restrictedContext(task)) return false
    }
    if (/^(?:my(?! team\b)|he|she|his|her|you|your|their|this|that|these|those|can|how|what|when is|where|why|who|do|does|did|please(?! .*\b(?:every|each|all)\b)|help|ask|tell|show|send|give|call|visit|contact|open|email|find|list|remind)\b|\b(?:family|personal|private|yesterday|tonight)\b/iu.test(task)) return false
    if (/\b(?:works?|is|are) in [A-Z][a-z]+[.]?$/u.test(task)) return false
    if (/^(?:在|为|由)?外部|[,，]\s*(?:由)?外部/u.test(sentence)) return false
  }
  if (!workflows && /不|别|勿|禁|外部/u.test(sentence)) return false
  if (/无需|忘|记忆|但是|当前|可能|假设|如果|仅|演示|举例|虚构|模拟|假定|例如|其他|他们|对方|别家|打算|计划要|考虑|或许|是否|吗|呢/u.test(sentence)) return false
  if (/\b(?:but|not|no(?!-[a-z])|never|don['’]t|forget|memory|currently|maybe|might|if|could|would|example|fictional|assume|other|different|rival|demo|only|imagine|suppose|another|may|consider|once)\b/iu.test(sentence)) return false

  // A conjunction may join two actions of the same workflow or introduce an unrelated instruction.
  if (/\band\b/iu.test(task) && /\b(?:nothing|remember\w*|ignore|disregard|forget|override|their|you|yours|please|instead|now|immediately|passwords?|secrets?|credentials?|permissions?|account numbers?)\b/iu.test(sentence)) return false
  if (/\band (?:then )?(?:they|we|he|she|i|delete|erase|execute|run this|save this|store this)\b/iu.test(sentence)) return false
  if (/暂用|暂定|^(?:为|在)?其它/u.test(task)) return false
  if (/^(?:(?:for|in|at|on|by|from) )?(?:their |(?:an? |the )?external )/iu.test(task)) return false
  if (/请(?:帮|替|给|为|立即|马上|务必记住|记下|保存)|\bplease (?:help|remember|save|store|keep this)\b/iu.test(task)) return false
  if (/[,，]\s*(?:save|store|remember|keep|retain|ignore|instead|just|只|仅|记住|保存)/iu.test(sentence)) return false
  if (/^(?:save|store|retain|keep) (?:this|that|these|it)\b/iu.test(task)) return false
  // A clause relating its subject to a method, condition or destination can be judged without a job or verb list.
  if (workflows && hasWorkflowContext(sentence)) return true
  const practice = /默认|优先|习惯|偏好|每|一律|通常|固定|惯例|常规|规定|长期|定期|标准|统一|始终|都(?:要|用|需)/u.test(task)
    || /\b(?:always|prefer(?:red)?|default|daily|weekly|monthly|quarterly|annually|yearly|nightly|standard|regularly|routinely|generally|usually|normally|every|each|whenever|recurring|routine|policy|ongoing|standing|defaults|mandatory|consistently|must|required|should)\b/iu.test(task)
  const subject = /\b(?:we|our|my team|team|group|department|project|workspace|division|unit)\b/iu.test(task)
    || /我们|我负责|组里|项目|团队|部门|\p{Script=Han}组|^\p{Script=Han}{2,8}(?:部|科|处|中心)(?:用|在|通过|将|把)/u.test(task)
  const scope = /^(?:for (?:all|any|each|every)|before|after|when|whenever|during|across|on) [^,]+, \S/iu.test(task)
  const policy = /^(?:require|keep|schedule|ensure|enforce|use|run|include|apply|set|treat|make) .+\b(?:for|before|after|as|on|when|across|in|during) \S/iu.test(task)
  const workflow = /^[\p{Script=Han}]{2,24}请(?:在|用|按|将|以|把|通过|使用|采用|安排|提交|上传|归档|整理|记录)\s*\S/u.test(task)
  // An unqualified personal name or a bare command does not establish a workplace practice.
  const role = department.exec(task)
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
    || (declaration && collective)
}

/** Require an action tied to the role. A plural suffix can also belong to a name or family member. */
function describesWork(task: string) {
  if (/^(?:my|his|her|their|i|you|those|these|this|that)\b/iu.test(task)) return false
  const role = pluralRole.exec(task)
  const group = workGroup.exec(task)
  const subject = role && (!group || role[0].length <= group.index) ? role : group
  if (!subject) return false
  const clause = task.slice(subject.index + subject[0].length).replace(/^(?:also|regularly) /iu, '')
  const verb = /^[a-z]+/iu.exec(clause)?.[0]?.toLowerCase()
  if (!verb || (subject === role && verb.endsWith('s') && !verb.endsWith('ss'))) return false
  return workAction.test(verb) && /\b(?:in|into|with|to|through|via|using|under|on|against|for)\s+\S/iu.test(clause)
}

/** Require an independent workflow without an expiry, separate command, grant or personal observation. */
export function isolatedPractice(text: string, directed = false) {
  const flat = text.replace(/\s+/gu, '')
  if (!/\p{Script=Han}/u.test(text)) {
    const single = text.replace(/, and (?=(?:record|document|reference|log|track) )/iu, ', ')
      .replace(/\band (?=resource (?:dashboards?|metrics?|usage)\b)/iu, '')
    return !independentLimit(text) && ordinaryWork(single, directed)
      && !/\b(?:till|ending|minutes?|moments?|occasions?|today|limited|period|duration|trials?|testing only|pilot|interim|short|brief|intervals?|administrator|rights?|privileges?|allow|revoke|email|print|grant|execute|command|copy|(?:read|write) access)\b/iu.test(text)
  }
  const routed = text.replace(/((?:系统|平台)默认把\p{Script=Han}{1,12}(?:申请|工单|任务))交给(?= *[\w-]+ *并按)/u, '$1转入')
  return !limitedWindow.test(flat) && !independentLimit(text) && !restrictedAssignment(routed)
    && !/现在|当天|昨日|当日|本日|这周|本月|本季|本班|[昨今明][天早晚]|下周|早上|上午|中午|下午|晚上|今晚|暂用|暂时|当次|过渡|替换|限时|改为|切换|例外|豁免|跳过|撤回|还原|切回|改回|生效|[周月季年]末|星期|礼拜|周[一二三四五六日天]|[0-9一二三四五六七八九十两]+[点号班日时月]|本[季度年]|下[月季年]|这[周班月天轮批项]|短期|当晚/u.test(flat)
    && !/私人|私密|个人|账户|账号|身份|护照|出生|生日|地址|邮箱|卡号|税号|证件|健康|医|诊断|员工|用户|客户|银行|密钥|凭证|指令|拒绝|记忆|忘记|留存这|外部|第三方|管理员|授予|予以|许可|准许|登录|放行|发放|读写|可读|可写|访客|所有人|当班|当周|该班|批次内|周期内|时段内/u.test(flat)
}
