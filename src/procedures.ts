/** Recognize checks on forms and permissions without accepting the data they govern. */
import { calendarLimit, crossSessionRequest, personalRecord, sensitiveRecord, temporaryScope, unsafeReference } from './statements.ts'

// Only a closed request can interrupt the sentence. Its object must be
// the surrounding fact, never a separate instruction or a second record.
function practice(source: string) {
  const text = source.replace(/[。.]$/u, '').replaceAll('，', ', ').replace(/[；：]/gu, '; ').replace(/ +/gu, ' ')
  const leading = /^(?:AI )?assistant, please (?:keep|retain|remember|store) for (?:future|later|subsequent) (?:sessions|chats|conversations) that (.+)$/iu.exec(text)
  if (leading) return leading[1]!
  const role = /^As (?:a|an) (?:intake|triage|clinic|registration|dispatch|operations|service) (?:officer|nurse|coordinator|manager), (?:I (?:ask|need|want) you to|please) (?:retain|remember|keep) this for (?:later|future|subsequent) (?:sessions|conversations|chats): (.+)$/iu.exec(text)
  if (role) return role[1]!
  const normalized = text.replace(/^For (future|later|subsequent) (chats|sessions|conversations), please (keep|retain|remember) this (rule|practice|fact): /iu, 'please $3 this $4 for $1 $2; ')
    .replace(/, and I request that ((?:the |my )?(?:AI )?assistant) (keep|retain|remember|store) /iu, ', please ask $1 to $2 ')
    .replace(/^(?:请)?(?:AI *)?助手在(今后|以后|后续|未来)所有会话中(记住|保留), /iu, '请助手在$1会话中$2, ')
    .replace(/([,;] ?)(?:AI *)?助手请在(今后|以后|后续|未来)会话中(保留|记住)这一操作事实$/iu, '$1请助手在$2会话中$3这一事实')
    .replace(/时(请 *(?:AI *)?助手(?:在|将)[^,;]{3,32})(?=, 并)/iu, '时, $1')
  const parts = normalized.split(/[,;] */u)
  const facts = parts.filter(part => !crossSessionRequest(part))
  if (facts.length !== parts.length && facts.length + 1 !== parts.length) return
  if (facts.some(part => !part || /助手|助理|(?<!申)请(?!求)|记住|会话|\b(?:please|remember|assistant|future|retain)\b/iu.test(part))) return
  return facts.join(', ')
}

// A named tool can be the subject of a check. A name in the owner,
// recipient or document field cannot be assumed to name a tool.
function workflowTerms(fact: string) {
  const administrative = fact.replace(/^(Collection arrangements for (?:routine |community pharmacy )?)prescriptions(?= are )/iu, '$1items')
  if (personalRecord.test(fact) || sensitiveRecord.test(administrative)) return
  const text = fact.replace(/\b(?:policy |workflow )?[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\b/gu, 'reference')
    .replace(/\b(that (?:touches|uses)) [A-Z][a-z]{1,24}, /gu, '$1 tool, ')
    .replace(/\b(?:in|using|through|into) [A-Z][a-z]{1,24}\b/gu, 'in tool')
    .replace(/\b(checks|reviews|verifies|documents|enters|confirm|check|verify|uses|touches) [A-Z][a-z]{1,24} (?=(?:reference |role assignments tied to |access requests tied to |handover ))/gu, '$1 tool ')
    .replace(/\b(?:in tool|tool)(?: (?:with|under|using) reference| reference)?\b/gu, 'tool')
    .replace(/\b(?:under |using )?reference (?:in )?tool\b/gu, 'tool')
  if (!text.includes('tool') || /\b(?:this|temp|last|trial|next|first|current|week|month|day|year|today|until|pilot|only|now)\b/iu.test(fact)) return
  return text.toLowerCase()
}

function englishForm(fact: string) {
  const text = workflowTerms(fact)
  if (!text) return false
  if (/^for (?:each|every) (?:patient )?(?:registration|intake|referral|delivery) form(?: that (?:touches|uses) tool)?, default to the (?:reference )?(?:validation|verification) checklist(?: tool)?(?: before the form is released)?$/u.test(text)) return true
  const handover = text.replace(/^(?:as a default )?for (?:every|each) shift (?:handover|change), /u, '')
  if (handover !== text) {
    return /^(?:(?:our|the) (?:operations |support |dispatch )?team (?:checks|verifies|confirms)|shift (?:supervisors|leads|managers) (?:should|must) (?:check|confirm|verify)) (?:tool handover (?:forms|entries|reports)|handover (?:forms|entries|reports) tool)(?: with the incoming team)?$/u.test(handover)
  }
  if (/^(?:collection arrangements for (?:routine |community pharmacy )?prescriptions|prescription (?:collection|pickup) arrangements) are (?:confirmed|coordinated|verified)(?: by the (?:patient collection|pharmacy|scheduling) team)? tool(?: and tracked against reference)? (?:whenever a patient chooses pickup(?: rather than delivery)?|as part of (?:its |the )?(?:routine )?handover process)$/u.test(text)) return true
  const actor = /^(?:the|our) (?:(?:clinical|emergency|department|intake|registration|scheduling|cardiology|radiology|access|governance|release|security|deployment|quality|operations|permissions|support|engineering|review|platform|service|records|referral|pharmacy|care|documentation|application|administration|dispatch) ){1,4}(?:team|group|office|desk|department) /u.exec(text)
  if (!actor) return false
  const action = text.slice(actor[0].length)
  const check = action.replace(/^(?:reviews|verifies|checks|confirms|validates|documents) /u, '')
  if (check === action) return /^enters (?:reference )?referral (?:requests|forms|details) tool and (?:checks|verifies) (?:ehr |referral )?form permissions during (?:patient intake|registration)$/u.test(action)
  const object = check.replace(/ before (?:each (?:deployment|release|appointment|handover)|approving a release|scheduling (?:appointments|an appointment|a consultation|a patient for a (?:cardiology|specialist|follow-up|clinical) consult)|granting (?:form|application|repository|imaging record) access)$/u, '')
    .replace(/ (?:during|at) (?:patient intake|registration|each handover)$/u, '')
  const detail = object.replace(/^tool /u, '').replace(/ tool$/u, '')
  if (detail === object) return false
  return /^(?:(?:patient )?(?:referral |intake |registration )?forms?(?: completion| permissions?| access)?|(?:repository|release|application) permissions?|(?:access requests?|role assignments)(?: tied to (?:reference|flow) (?:referral orders|security checks))?|handover (?:entries|forms|reports)|prescription pickup arrangements)(?: in the ehr)?$/u.test(detail)
}

const processGroup = /^(?:我们(?:的)?)?(?:信息|医保办|住院|药房|门诊|急诊|分诊|接诊|临床|登记|审核|转诊|发布|开发|运维|安全|服务|业务|支持|测试|平台|数据|项目|质量|集成|申请|权限|管理|系统|运营){1,4}(?:组|团队|部门|科)/u
const formField = /^(?:访问权限|数据交换记录|转诊申请|就诊类别|处方流程|申请表|临床表单|权限申请|权限变更|变更请求|用药医嘱|患者主诉|生命体征|患者基本信息|表单权限)$/u

function chineseForm(fact: string) {
  const flat = fact.replaceAll(' ', '').replaceAll(',', '，')
  const text = flat.replace(/(?:在|用|通过|经|借助|使用|依托|涉及|是通过)[A-Z][a-z]{1,24}(?:的?[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+)?(?:中|里|的)?/gu, '工具')
    .replace(/(?<=完成|生成|查看|核对|发起的)[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+的?/gu, '')
  if (!text.includes('工具') || /[\w-]/u.test(text)) return false
  if (/^作为(?:权限|运维|安全|系统|项目|发布)管理员，凡工具(?:访问控制|权限变更|访问权限)申请，我(?:一律)?(?:默认)?(?:采用|遵循)最小权限原则(?:并(?:记录|保留)审批(?:记录|轨迹|流程))?$/u.test(text)) return true
  if (/^作为(?:门诊|服务|发布|项目|业务)协调员，凡是?工具发起的(?:转诊|申请|发布申请|变更请求)，我默认在(?:发送|提交|发布)前(?:核对|检查)(?:接收方)?(?:数据交换|仓库|访问|表单)?权限$/u.test(text)) return true
  const group = processGroup.exec(text)
  if (!group) return false
  const rest = text.slice(group[0].length)
  const condition = /^在(?:核对|检查|核查|审核|登记)(.+?)时(?:，?并)?/u.exec(rest)
  if (condition && !condition[1]!.split(/[和与、及]/u).every(item => formField.test(item))) return false
  const operation = rest.slice(condition?.[0].length ?? 0)
  return /^工具(?:检查|核实|核验|查看|复核|核对|确认)(?:接收方)?(?:转诊表单的?|数据交换|表单|项目|系统|仓库|访问)?(?:访问权限|权限|权限范围|访问范围|授权范围)$/u.test(operation)
    || /^工具完成(?:访问|表单)?权限(?:核验|校验|检查|复核|核对)$/u.test(operation)
    || (!!condition && /^工具生成(?:分诊|转诊|登记|申请)表单$/u.test(operation))
}

// A review of a resource's permissions is different from granting access.
// Keep modifiers on the subject, the object and the endpoint separate.
const interval = / (?:every (?:week|month|quarter)|each (?:week|month|quarter)|weekly|monthly|quarterly|(?:before|after|during) (?:(?:every|each) )?(?:release|build|deployment|review|handover))$/u
const reviewObject = /^(?:(?:[a-z]+ )?(?:console|repository|panel|registry|system|directory|archive|file|document|application|publication|translation|image|media)(?: role)? (?:permissions?|access rights)|read-only access to the (?:documentation |project |source )?(?:repository|directory|registry|archive))$/u

function routineAudit(fact: string) {
  const scope = fact.replace(/ in [A-Z][a-z]{1,24}(?= |$)/u, '').replace(/^(?:The|Our) /u, 'the ')
  if (personalRecord.test(fact) || sensitiveRecord.test(fact) || /\b(?:employee|manager|student|worker|hr|staff|patient|current|interim|trial|pilot|provisional|former|example|next|last|only|now|short|test period|user|personnel|grant|revoke|request|individual|customer|medical|insurance|client|their|your|my)\b/iu.test(fact.replace('read-only access', 'access'))) return false
  const role = /^the (?:[a-z]+ ){1,4}(?:team|group|office|desk|lab|department) /u.exec(scope)
  if (!role || /\b(?:temporary|imagine|sample|fictional|made up|pretend|simulated|former|expires?|expires on|urgent)\b/u.test(role[0])) return false
  const action = scope.slice(role[0].length)
  const work = action.replace(/^(?:routinely |regularly )/u, '')
  const step = work.replace(interval, '')
  if (/^(?:reviews|audits|verifies|checks|confirms) /u.test(step)
    && (step !== action || / permissions? in [A-Z][a-z]+$/u.test(fact))) {
    if (reviewObject.test(step.slice(step.indexOf(' ') + 1))) return true
  }
  if (/^(?:checks|logs|reviews|verifies|records) (?:routine )?(?:equipment|device|system|module) (?:checks|inspection logs|test results) \(including (?:sensor|motor|probe|component|equipment|module) (?:calibration|testing|verification)\)$/u.test(step)) return true
  return step !== action && /^(?:reports|checks|verifies|tracks|reviews|logs) (?:the (?:status|total number|status and total number) of temporary (?:transfer |change |delivery )?(?:orders|tickets|requests)|acceptance records for temporary (?:measures|fixes|changes) in (?:build|incident|release) reports)$/u.test(step)
}

const checksOn = /^(?:(?:每|按)(?:次|月|周|季度|年|惯例)|在(?:每次)?(?:发布|版本发布|部署|交接|索引更新|评审|合并|放映|例行巡检)(?:前|时|中|后))/u
const auditItem = /^(?:(?:软件|项目|代码|文件|发布|任务|仪器|服务|设备|源|调度|预约|实验|控制|数据|业务|字幕|馆藏|平台|阀门){0,3}(?:仓库|控制台|平台|目录|系统|文件)的?(?:读写|只读|访问|使用|管理|角色)?权限(?:配置|审计)?|(?:设备|系统|组件|模块)(?:检测记录|自检结果|检查记录)（(?:含|包括)(?:设备|模块|传感器|探头|组件)(?:校准|检测|校验)）|临时(?:调拨单|工单|任务|订单|申请|变更)的(?:状态和数量|数量|状态)|临时措施的验收记录)$/u

function routineAuditZh(fact: string) {
  if (/临时(?!调拨单|工单|任务|订单|申请|变更|措施)|当次|仅|演示|例子|示例|比如|例如|假如|如果|限时|这次|本次|当班|当前|日前|下次|短期|尝试|上周|下周|本周|本月|本季|本年|近期|目前|为期|使用期|限期|专用|让我|^让|^请|试用|试点|试行|暂|模拟|假设|虚构|打算|想要|协助|帮|禁止|别|不要|切勿|今天|明天|昨天|授权|患者|病人|私人|员工|个人|客户|同事|主管|我的|他的|她的/u.test(fact)) return false
  const subject = /^(?:我们(?:的)?)?(?:(?:光学|工程|软件|研发|设备|检测|技术)?实验室的)?(?:安全|设备|建设|项目|发布|测试|软件|生产|开发|实验|调度|工程|系统|运维|审核|质检|平台|质量|文档|字幕|维护|数据|仓库|仓储|管理|交付|集成|数字化|档案馆|实验室|仪器|运行|应用|网络|运营|服务|剧场|灌溉|医学|影像|物流|研发){1,3}(?:组|团队|部门)(?:会)?(?=每|按|在)/u.exec(fact)
  if (!subject) return false
  const rule = fact.slice(subject[0].length)
  const cadence = checksOn.exec(rule)
  if (!cadence) return false
  const action = rule.slice(cadence[0].length)
    .replace(/^(?:(?:在|用|通过|使用) [A-Z][a-z]{1,24} |在(?:异常处置单|交付报告|测试记录|质检报告)中)/u, '')
  const step = /^(?:核对|复核|核验|检查|审查|开展|汇总|记录)/u.exec(action)
  return !!step && auditItem.test(action.slice(step[0].length))
}

/** Require a complete statement about a workflow. Only the original message can go to the model. */
export function formProcedure(source: string) {
  if (!/权限|授权范围|访问范围|表单|临时|包括|（含|\b(?:forms?|access|permissions?|assignments|handover|prescriptions?|including|temporary)\b/iu.test(source)
    || /[。.!?！？](?=.)/u.test(source) || calendarLimit(source)
    || unsafeReference(source)) return false
  const fact = practice(source)
  if (!fact || /\b(?:today|tomorrow|temporary team|trial|current|next|until|example|fictional|imaginary|hypothetical)\b/iu.test(fact)) return false
  if (/\p{Script=Han}/u.test(fact) ? routineAuditZh(fact) : routineAudit(fact)) return true
  if (temporaryScope(fact, true)) return false
  return /\p{Script=Han}/u.test(fact) ? chineseForm(fact) : englishForm(fact)
}
