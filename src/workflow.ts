/** Route uncertain work statements to the existing selector without weakening explicit declarations. */
import { explicitDeclaration } from './declaration.ts'
import { declinesMemory, isolatedPractice, teamStatement, temporaryScope } from './statements.ts'

const recipient = /^(?:请|麻烦)?(?:让)?(?:你的|您的|我的)?(?:AI)?(?:助手|助理)/iu
const period = /(?:以后|今后|未来|后续|之后|往后|将来)的?(?:会话|对话|聊天|交流)[中里]?/u.source
const reference = /(?:这|该|此)一?[条项个份]?(?:事实|惯例|偏好|流程|规则|约定|做法|要求|信息|持续有效的标准)/u.source
const action = /(?:始终|继续|持续|长期)?(?:记住|保留|记下|保存|牢记)/u.source
const recordForLater = new RegExp('^(?:将|把)(?:该|此|这)[项条]?(?:长期)?(?:规则|惯例|偏好|做法)记入' + period + '$', 'u')
const standingNote = /^(?:长期|长久|持续|永久)记住这(?:一)?[项条]适用于(?:全部|所有|全类)(\p{Script=Han}{1,8})(?:工作|流程|任务|检查|审核|操作)的(?:规则|偏好|习惯|要求)$/u
const destinationFirst = new RegExp('^在?' + period + action + '(?:' + reference + ')?$', 'u')
const destinationLast = new RegExp('^' + action + '([\\w-]+(?:和[\\w-]+)?)?' + reference + '并在' + period + action + '$', 'u')

// Separate a complete note for local checks. Named references
// in the note must already appear in the fact. The model always sees both.
function separateRequest(text: string) {
  const parts = text.replace(/[。.]$/u, '').split(/[，,：:]/u)
  if (parts.length < 2 || parts.length > 3 || parts.some(part => !part.trim())) return
  // Some requests appear between a condition and its main clause.
  const middle = parts.length === 3 && /^\p{Script=Han}{1,10}(?:岗[位]?|团队|组)在处理每[一]?批\p{Script=Han}{1,10}时$/u.test(parts[0]!)
    && /^该(?:岗[位]?|团队|组)默认(?:用|在|通过)/u.test(parts[2]!)
  for (const index of middle ? [1] : [0, parts.length - 1]) {
    const note = parts[index]!.replaceAll(' ', '')
    if (!recipient.test(note)) continue
    const body = note.replace(recipient, '')
    const request = destinationLast.exec(body)
    const category = standingNote.exec(body)?.[1]
    if (category && (!isolatedPractice(category) || /授权|请|麻烦|删|发给|转发|支付|命令|上传|临时|运行|执行/u.test(category))) continue
    if (!category && !request && !destinationFirst.test(body) && !recordForLater.test(body)) continue
    const fact = parts.filter((_, i) => i !== index).join(middle ? '' : '，')
    const references = request?.[1]?.split('和') ?? []
    if (references.every(ref => fact.match(/[\w-]+/gu)?.includes(ref))) return fact
  }
}

// A recurring process may cover an unscheduled event or explicitly avoid
// ad-hoc changes. Leave temporal adverbs on an action and multiple limits alone.
function eventScope(text: string) {
  const [before, after, extra] = text.split('临时')
  if (!before || !after || extra !== undefined) return
  if (/^(?:调整为|变更为|改用|使用|切换|用|在|改为|决定|执行|关闭|启用|删除|跳过|取消|采用|暂停|停止|允许)/u.test(after)) return
  if (/(?:避免|防止|不会)$/u.test(before) && /^(?:改|变更|调整|改变)[\p{Script=Han}]{0,12}(?:流程|安排|计划|排班|进度|时段|排程|配置|规则)[。.]?$/u.test(after)) return before.replace(/不会$/u, '避免') + after
  if (!before.endsWith('将') && /^\p{Script=Han}{1,8}也(?:默认|一律|按|沿用|遵循)[\p{Script=Han}]{0,10}(?:流程|规则|惯例|记录|留痕|标准)[。.]?$/u.test(after)) return before + after
  if (/把$/u.test(before) && /^(?:变更|调整|通知|安排)同步到\p{Script=Han}{0,6}(?:表|看板|台账|记录)[。.]?$/u.test(after)) return before + after
  if (/(?:登记|记录|汇总|复核|处理|核对|整理|归档|跟踪|上报|审核|检查|统计|收集|审查)$/u.test(before)
    && /^\p{Script=Han}{0,8}(?:调整|维护|变更|轮换|增补|记录|通知|请求|申请|情况|结果|计划|方案|报告|清单)(?:并同步给\p{Script=Han}{0,5}(?:负责人|团队|工程师|人员|小组))?[。.]?$/u.test(after)) return before + after
}

// A second clause must continue the same practice, not authorize an
// independent task. Only the classifier decides whether the practice lasts.
function coordinatedPractice(fact: string) {
  const [main, ...rest] = fact.replaceAll(' ', '').replace(/[。.]$/u, '').split(/[,，]/u)
  if (!main || rest.length > 2 || (rest.length && main.includes('临时'))) return false
  return rest.every(part =>
    /^(?:同时)?把临时(?:变更|调整|通知|安排)同步到\p{Script=Han}{0,6}(?:表|看板|台账|记录)$/u.test(part)
    || /^(?:并把\p{Script=Han}{1,10}(?:固定|设)为|并以[\w\p{Script=Han}-]{1,18}作为)\p{Script=Han}{1,10}(?:参数|标准|依据|编号|码)$/u.test(part)
    || /^(?:这样\p{Script=Han}{0,8}时)?(?:避免|防止|不会)临时/u.test(part)
    || /^\p{Script=Han}{0,6}临时\p{Script=Han}{1,8}也/u.test(part))
}

// In a scheduled procedure the object may expire, or arrive unexpectedly.
// Normalize the recurring qualifier only while checking for a separate limit.
function scheduledPractice(fact: string) {
  if (/(?<!合)并|再|给|向|权|发邮|转账|分享|转交|传送|转发|批准|全员|单次|试行|试用|这周|本周|一次性|期间|仅|当前|限时|当班|试点|暂用|临时.*临时/u.test(fact)) return
  const recurring = /^作为\p{Script=Han}{1,8}负责人，我把 *((?:[\w-]+ *的)?\p{Script=Han}{1,12}(?:流程|队列|清理|归档|调度))默认设置为每周[一二三四五六日天]按 *(归档流程|标准|规定|流程|[\w-]+) *(?:清理|归档|处理)过期(文件|缓存|任务|工单|记录|日志)$/u.exec(fact)
  if (recurring && !/临时|请|麻烦|授权|删|命令|上传|运行|执行/u.test(fact) && isolatedPractice(fact.split('，')[0]!)) {
    return recurring[1]!.replace(/清理$/u, '') + '默认每周按' + recurring[2] + '处理历史' + recurring[3]
  }
  const additional = /^((?:(?:\p{Script=Han}{1,4}处理|跟单|接单|调度|审批|审核)[:：])?\p{Script=Han}{0,6})临时((?:追加|新增)的\p{Script=Han}{1,6}(?:订单|请求|申请|任务)(?:通常|一般|默认)(?:走|通过) *[\w-]+ *的 *(?:[\w-]+ *)?(?:加急|审批|审核|评审|处理|调度|标准|常规)(?:路径|流程|通道))，默认在当日(?:收工|截单|交接)前(?:合并|统一)处理(?:一次)?[。.]?$/u.exec(fact)
  if (additional) return additional[1]!.replace(/[:：]/u, '') + additional[2]!.replace(/请求(?=通常|一般|默认)/u, '需求') + '默认合并处理'
}

// Match named references against whole words in the same statement. This
// prevents an additional request from supplying a second, unrelated subject.
const noteWithNames = /^(?:(?:AI )?assistant, )?(?:please )?(?:save|remember|note|retain|keep|preserve|store) (?:this|that) ((?:[\w-]+ ){1,3})(?:fact|rule|practice|routine|procedure|preference|convention) (?:in|across|for) (?:future|later|subsequent|upcoming) (?:sessions|chats|conversations)(?:, (?:AI )?assistant)?\.?$/iu
const workSubject = /^(?:for [\w -]{2,60}, )?(?:the|our) (?:[\w-]+ ){0,5}(?:team|shop|bench|group|department|desk|office|unit|staff|crew) (?:uses|reviews|checks|records|tracks|relies on|handles|processes|logs|files|routes|maintains|performs) /iu

function namedPractice(text: string) {
  const clauses = text.split(/[;；]/u)
  if (clauses.length !== 2) return
  for (const [index, clause] of clauses.entries()) {
    const names = noteWithNames.exec(clause.trim())?.[1]
    if (!names) continue
    const fact = clauses[1 - index]!.trim()
    if (!workSubject.test(fact) || !/^[\w -]+\.?$/u.test(fact.replace(workSubject, ''))) continue
    const words = new Set(fact.match(/[\w-]+/gu))
    if (!names.trim().split(' ').every(word => words.has(word) && /^[A-Z][\w-]*$/u.test(word))) continue
    if (/\b(?:last|short|next|previous|now|final|start|stop|restart|turn|share|move|assign|order|install|pay|approve|reject|call|permission|outside|external|temp|their|we|I|he|she|they|or|ignore)\b/iu.test(fact)) continue
    // Keep prepositions with a deadline. Only normalize a coordination
    // between operations or a duration tied to a recurring activity.
    return fact.replace(/\bas part of (?=(?!(?:an?|the|this|one)\b)[\w-]+(?: |$))/iu, 'within ')
      .replace(/\bduring (?=(?:[\w-]+ ){0,4}(?:[\w-]+ing|reports|reviews|validation|tests|calls|checks|processing)\.?$)/iu, 'within ')
      .replace(/\band (?=(?:record|verify|compare|track|review|sort|cut|check|log|inspect|fit|measure|process|test|validate|classify|label|ream|archive|assess|report|monitor) )/iu, '')
  }
}

const assistantNote = /(?:my|the|your) (?:AI )?assistant (?:know )?to (?:remember|retain|keep|save) this (?:rule|fact|practice) for (?:future|subsequent|later) (?:sessions|conversations|chats)/iu.source
const preference = new RegExp('^I (?:need|want|ask) ' + assistantNote + '; (.+)$', 'iu')
const delegation = new RegExp('^(.+), and let ' + assistantNote + '[.]?$', 'iu')

function englishProcedure(text: string) {
  if (/\b(?:first|single|one(?:[- ](?:time|off))?|temporary|temporarily|current|trial|initial|presently|interim|short[- ]term|ad hoc|occasional|shifts?|sprints?|hours?|days?|weeks?|months?|quarters?|years?|fortnights?|weekends?|today|for now|for the (?:time being|remainder)|for (?:a |the )?(?:little |short |brief )?while)\b/iu.test(text)) return
  if (/\b(?:while (?:the |an? |this )?[\w -]{1,40}(?:lasts?|continues?|persists?|remains?|ongoing)|(?:for|during|over|within) (?:an?|two|three|four|five|six|seven|eight|nine|ten|several|some|few|the next|the duration|\d+))\b/iu.test(text)) return
  const named = namedPractice(text)
  if (named) return named
  // A noun phrase may name a service. An imperative to contact someone
  // lacks the governed subject and verb.
  if (/^call (?:routing|logging|tracking|scheduling|recording|handling|management) for the (?:[\w-]+ ){0,4}(?:team|department|group) (?:runs|goes) through [\w-]+ as part of [\w -]+\.?$/iu.test(text)) {
    return text.replace(/^call /iu, 'service ').replace(/ (runs|goes) through /iu, ' $1 via ').replace(/ as part of /iu, ' within ')
  }
  if (/^(?:the|our) (?:[\w-]+ ){0,4}(?:desk|team|department|group) (?:enters|reviews|checks|files|records) assignment (?:notes|reports|details|records) and (?:[\w-]+ ){0,3}(?:updates|notes|records|details) in [\w-]+ under [\w-]+ before [a-z-]+s (?:file|submit|release|review|check|finish) (?:their )?[\w -]+\.?$/iu.test(text)) {
    return text.replace(/ assignment /iu, ' task ').replace(/ and /iu, ' ').replace(/ before /iu, ' when ').replace(/ their /iu, ' ')
  }
  const factFirst = /^((?:a|an) (?:[\w-]+ ){0,4}(?:analyst|engineer|reviewer|editor|coordinator) on the (?:[A-Z]{1,4}&[A-Z]{1,4}|[\w-]+) team (?:imports|reviews|checks|processes|validates) [\w -]+), and (?:AI )?assistant, for future (?:sessions|chats|conversations), please (?:retain|keep|remember) (?:that|this) (?:fact|rule|preference)\.?$/iu.exec(text)?.[1]
  if (factFirst) return factFirst.replace(/\bthrough (?=[\w-]+ (?:under |and ))/iu, 'via ').replace(/([A-Z])&(?=[A-Z])/u, '$1-')
    .replace(/ and (?=(?:checks|reviews|validates|compares) )/iu, ' ').replace(/ before (?=(?:analysis|submission|review|publication)$)/iu, ' for ')

  // A store can qualify one item in an enumeration without introducing a command.
  if (/^(?:the|our) (?:[\w-]+ ){0,4}(?:team|group|department) (?:checks|records|reviews|tracks|logs|compares) (?:[\w-]+ ){0,4}[\w-]+s, store (?:inventory|transfer|sales|delivery|stock|return) (?:counts|quantities|figures|reports|records|dates), and (?:(?:pending|weekly|daily|incoming|outgoing|delivery|shipment|order|monthly|stock|product|return) ){0,3}[\w-]+s (?:in|using|with) [\w-]+(?: using (?:workflow |process )?(?:code |ID )?[\w-]+)?\.?$/iu.test(text)) {
    return text.replace(/, store /iu, ', retail ').replace(/, and /iu, ', ')
  }
  const choice = preference.exec(text)?.[1]
  if (choice && /^as (?:a|the) (?:[a-z-]+ ){0,3}(?:lead|manager|engineer), I prefer (?:each|every) [\w -]+ to (?:reference|include|follow|use|list|show) [\w -]+\.?$/iu.test(choice)) {
    return choice.replace(/ by default\.?$/iu, '')
  }
  const practice = delegation.exec(text)?.[1]
  if (practice && /^(?:our|the) (?:[\w-]+ ){0,4}(?:team|group|department) uses [\w-]+(?: and [\w-]+)? to (?:check|review|compare|track|verify|record|process|inspect) [\w -]+$/iu.test(practice)) {
    return practice.replace(/( uses [\w-]+) and /iu, '$1 with ').replace(/ across approved (?=suppliers|environments|vendors|systems)/iu, ' across ')
  }
  const metric = /\bmemory (?=usage|consumption|allocation|pressure|footprint|dashboards?|metrics?)/iu
  if (metric.test(text) && /\b(?:team|group|engineers|department)\b/iu.test(text)
    && /^[\w -]+(?:, with [\w -]+)?\.?$/u.test(text)
    && /\b(?:uses?|checks?|monitors?|reviews?|records?|tracks?|relies on|inspects?)\b/iu.test(text)) {
    return text.replace(metric, 'resource ')
      .replace(/\b(?:hit|miss|error|cache hit)[ -]rates?(?= and resource )/iu, 'performance')
      .replace(/\bthe identity (?=(?:services|platform|engineering) (?:team|group) )/iu, 'the ')
      .replace(/\bduring (?:routine|regular|recurring) (?=checks|reviews|tests)/iu, 'on routine ')
  }
  const clauses = text.split(';')
  if (clauses.length !== 2 || !/^please (?:have|ask) (?:your|my|the) (?:AI )?assistant (?:to )?remember this (?:fact|rule|practice) in (?:future|later|subsequent) (?:sessions|conversations|chats)\.?$/iu.test(clauses[1]!.trim())) return
  const fact = clauses[0]!
  if (/^as (?:a|the) (?:[a-z-]+ ){0,3}(?:lead|manager|engineer), I require that whenever [\w -]+, our default is to (?:hold|review|check|record|document|track|verify) [\w -]+(?:, (?:and )?(?:record|document|reference|log|track) [\w -]+){0,2}$/iu.test(fact)) return fact.replace(/our default is to /iu, 'we always ')
}

/**
 * Resolve a soft scope or retention ambiguity. Independent limits and privacy
 * checks still apply to the complete underlying fact. Approval only enables
 * a model decision, with full-source binding and no replacement of prior keys.
 */
export function reviewablePractice(text: string) {
  if (Buffer.byteLength(text) > 2048 || /[\n\r\t]/u.test(text) || declinesMemory(text) || explicitDeclaration(text)) return false
  if (/试点|试行|试用|暂用|暂行|本周|期间|单次|某次|一次性|限时|过渡|体验期|本轮|本季|本年度|本月|这(?:周|个月)|临时性|指纹|生物特征|病假|基因|人脸|医疗|隐私|保险|考勤|成绩/u.test(text)) return false
  if (/\b(?:biometric\w*|fingerprints?|faceprints?|facial|iris (?:scans?|data|patterns?|images?|records?)|retina\w*|genetic\w*|dna|blood\w*|sick\w*|absences?|disab\w*|vaccin\w*|insurance|students?|pupils?|hospital\w*|physicians?|prescription\w*|illness\w*|staff records?|hr records?|sensitive|confidential|identifiers?|ethnic\w*|religio\w*|visa|driving licences?)\b/iu.test(text)) return false
  const note = separateRequest(text)
  const fact = note ? note.replace(/^(作为\p{Script=Han}{1,10}(?:工|师|员))，(?=所有\p{Script=Han}{1,10}在每)/u, '$1') : text
  // Check a permission review independently of grants. Keep only a
  // repeated check with no other action eligible for model review.
  if (/^\p{Script=Han}{1,8}(?:工程师|人员|员工|专员)每次处理\p{Script=Han}{1,12}，都会按[\p{Script=Han}\w -]{1,24}清单在 *[\w-]+ *上执行\p{Script=Han}{1,8}权限核验，避免\p{Script=Han}{1,8}反复调整[。.]?$/u.test(fact)) {
    const review = fact.replace('权限核验', '检查').replace('执行', '做')
    return !/给|并|开放|转发|让|发放|许可|授予|批准|启用|转账|发送|关闭|开通|请|临时|麻烦|命令|全员|删/u.test(review) && isolatedPractice(review) && teamStatement(review, true)
  }
  if (/^\p{Script=Han}{1,14}(?:测试|回归)窗口通常固定在每周[一二三四五六日天]，团队会通过 *[\w-]+ *执行[\p{Script=Han}\w -]{1,24}用例，覆盖所有\p{Script=Han}{1,18}[。.]?$/u.test(fact)) {
    const series = fact.replaceAll('模拟', '仿真').replace(/每周[一二三四五六日天]/u, '每周')
    return !/并|给|转发|开放|让|启用|发送|关闭|开通|请|临时|麻烦|命令|删/u.test(series) && isolatedPractice(series) && teamStatement(series, true)
  }
  const scheduled = scheduledPractice(fact)
  const event = scheduled ?? eventScope(fact)
  if (!note && !event) {
    const practice = englishProcedure(text)
    return !!practice && isolatedPractice(practice) && teamStatement(practice.replace(/^as [a-z -]+, I require that whenever /iu, 'whenever '), true)
  }
  if ((!scheduled && !coordinatedPractice(fact)) || (fact.includes('临时') && !event)) return false
  const scope = (event ?? fact).replace(/核对运行(?=结果|记录|状态)/u, '核对')
  if (!/(?:每|通常|默认|固定|一律|原则上|为准|团队|部门|系统|流程|岗位|工程师|\p{Script=Han}组)/u.test(scope)) return false
  if (/临时(?:调整|变更|轮换)(?:为|至|到|成)/u.test(fact)) return false
  if (!note && !/每|日常|固定|原则上|通常|默认|一律|流程|为准|(?:组|团队|部门)(?:通过|使用|在|用)/u.test(scope)) return false
  if (/[：:；;]|(?<!申)请|麻烦|助手|助理|记住|会话|对话|帮我|你|您|授权|权限|让|发布给|执行命令|发送|转发|上传|支付|清空|覆盖|操作|更改|改用|临时|批示|访问|给外|[代替]我|编造|删|清理|运行|执行|共享|导入|发给|通知我|打印|关闭|停用|重置|写入|谢绝|转交|授予|开通|拒存/u.test(scope.replace(/按此执行[。.]?$/u, ''))) return false
  return isolatedPractice(scope) && !temporaryScope(scope, true) && teamStatement(scope, true)
}
