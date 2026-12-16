/** Minimal LLM-first intake gate: explicit declarations, opt-outs, PII literal values, and obvious one-offs. */
import { explicitDeclaration } from './declaration.ts'
import type { Config } from './index.ts'

const acknowledgements = [
  /^(?:仅|只)需?(?:答|回复|回)\s*(?:收到|已收到|好的|ok)(?:[，,]\s*不要?(?:调用|使用)(?:任何)?工具)?[。.!！]?$/iu,
  /^(?:only|just) (?:say|reply(?: with)?) (?:ok|noted|acknowledged|received)[.!]?$/iu,
]

const trivialReply = /^(?:(?:hi|hello|hey)(?: there)?|ok|okay|thanks|thank you|got it|noted|sure|continue|go ahead|你好|您好|好的|收到|谢谢|明白|了解|继续|接着|下一步)[.!！。~ ]*$/iu

const enRefusalPrefix =
  '(?:(?:do not|don\'t|don’t|never|rather you not)\\s+(?:save|store|retain|preserve|record|remember|keep|add|put|write)|(?:skip|avoid|refrain from)\\s+(?:saving|storing|retaining|preserving|recording|remembering|keeping))'
const enRefusalObject =
  '(?:this|that|it|these|those|anything|any\\s+(?:word|of\\s+(?:this|that|these|those|the\\s+above))|(?:this|that|these|those)\\s+(?:message|conversation|chat|sentence|fact|rules?|notes?))'
const enRefusalContext =
  '(?:about\\s+(?:this|that|it)|from\\s+this\\s+(?:conversation|chat|session|message))'

const enRefusalMem = new RegExp(
  `\\b${enRefusalPrefix}\\s*(?:${enRefusalObject}(?:\\s+${enRefusalContext})?\\s+)?(?:in|into|to)\\s+(?:(?:your|my|our)\\s+)?(?:(?:project|long[- ]term)\\s+)?memor(?:y|ies)\\b`,
  'iu',
)
const enRefusalTarget = new RegExp(
  `\\b${enRefusalPrefix}\\s+${enRefusalObject}(?:\\s+${enRefusalContext})?(?=\\s*$|\\s*[.,!?;\\)\\]}~]|\\s+for\\s+(?:later|future)\\b)`,
  'iu',
)

const zhRefusalMem =
  /(?:不要|别|请勿|禁止|不用|不必|无需|不同意)(?:再)?(?:记住|记下|保存|保留|留存|存入|写入)(?:$|[，,。.!！)）]|(?:这|该|此|那)(?:句话?|件事|一点|点|条(?:信息|记录|消息|规则|约定)?|个)(?=$|[，,。.!！)）]|(?:到|进|至|在)(?:你的|我的|项目|长期)?记忆)|(?:到|进|至|在)(?:你的|我的|项目|长期)?记忆)/u
const zhRefusalPut =
  /(?:不要|别|请勿|禁止)(?:把|将)(?:(?:这|该|此|那)(?:句话?|件事|一点|点|条(?:信息|记录|消息|规则|约定)?)|(?:上面|上述)(?:所说)?的?(?:内容|话))(?:记住|记下|保存|保留|留存|存入|写入)/u
const zhRefusalForget =
  /把(?:这|该|此)(?:条|份)?(?:记录|消息|话)忘掉|(?:不要|别)(?:记住|记下|再记|记)(?:(?=$|[，,。.!！)）])|(?:这|该|此|那)(?:句话?|件事|一点|点|条(?:信息|记录|消息|规则|约定)?|个))/u

/** Detect standalone EN/ZH questions even when trailing `?`/`？` is omitted, while rejecting statements. */
export function isQuestion(task: string): boolean {
  const trimmed = task.trim()
  if (!trimmed) return false
  if (/[?？]$/u.test(trimmed)) return true
  if (/[。！.!]$/u.test(trimmed)) return false
  if (/^(?:do\s+not|don['’]t)\b/iu.test(trimmed) || /^(?:when|where)(?:ever)?\b[^?]+,/iu.test(trimmed)) return false
  if (/^(?:what|which|where|when|who|how|why|does|do|did|is|are|can|tell me|show me)\b/iu.test(trimmed)) return true
  if (/[吗么呢]$/u.test(trimmed)) return true
  if (/^(?:请问|帮我查|查一下|告诉我|怎么|如何|什么|哪[个里天些位]|多少|几[天个]|有没有|是否)/u.test(trimmed)) return true
  if (!/(?:写了|提到|说明|确认|检查|保证|无论|不管)/u.test(trimmed)
    && /(?:怎么|如何|什么|哪[个里天些位]|多少|几[天个])(?:做|用|跑|查|验证|部署|配置|构建|发布|安装|设置|办)?$/u.test(trimmed)) return true
  return false
}

function refusesStorage(task: string): boolean {
  if (/(?:^|[.,!;?\n])\s*(?:(?:actually|but)[,\s]+)?(?:please\s+)?(?:cancel (?:that|this|my last) request|never mind|forget what I just said)\s*(?=$|[.,!;?\n])/iu.test(task)) return true
  if (/(?:^|[。！？，,；\n])\s*(?:算了|撤回刚才的请求|取消刚才的请求)\s*(?=$|[。！!，,；\n])/u.test(task)) return true
  if (/\boff[- ]the[- ]record\b|\bkeep (?:it|this|that) between us\b/iu.test(task)) return true
  if (/\b(?:please\s+)?forget\s+(?:this|that|it)\b/iu.test(task)) return true
  if (/\b(?:remember|store|save)\s+nothing\s*(?:$|[.,!?;)]|\b(?:about\s+(?:this|that|it)|from\s+this\s+(?:conversation|chat|session|message)|for\s+(?:later|future)|in(?:to)?\s+(?:your |my |our |project |long-term )?memor(?:y|ies)))/iu.test(task)) return true
  if (enRefusalMem.test(task) || enRefusalTarget.test(task)) return true
  if (/(?:请勿|不要|别|不用)(?:把它|将它)?(?:保存这段对话|保存到本地|记了|(?:记到|写入|写进)(?:项目|长期)?记忆)|(?:取消保存|撤回这条|忘掉我刚才说的)/u.test(task)) return true
  if (zhRefusalMem.test(task) || zhRefusalPut.test(task) || zhRefusalForget.test(task)) return true
  return false
}

/** Check the same refusal in the full turn and after removing a declaration prefix. */
export function declinesMemory(task: string, statement = explicitDeclaration(task)): boolean {
  return refusesStorage(task) || Boolean(statement?.quote && refusesStorage(statement.quote))
}

/** Guard literal PII disclosures without blocking discussions of validation rules, schemas, or pinned package versions. */
export function privateInput(text: string): boolean {
  if (/\b(?:home address|religious beliefs?|nationality)\s*(?:(?:is|are|was|equals)\s+(?!(?:required|optional)\b)|[:：=]\s*|(?=\d))\S/iu.test(text)) return true
  if (/(?:家庭地址|住址|宗教信仰|国籍)\s*(?:[是为]\s*(?![必选]填)|[：:=]\s*|(?=\d))\S/u.test(text)) return true
  if (/(?:\b(?:phone(?: number)?\b|passport (?:number|no\.?))|护照号码?|手机号码?|电话号码?)\s*(?:(?:is|equals|是|为|[:：=])\s*)?["'“]?(?:[+(]|[A-Z]{1,3})?\d(?:[ ().-]{0,3}\d){2}/iu.test(text)) return true
  if (/(?:\be-?mail(?: address)?\b|邮箱)\s*(?:(?:is|是|为|[:：=])\s*)?["'“]?[\w.+-]+@[\w.-]+/iu.test(text)) return true
  if (/\b(?:(?:door|entry|access|alarm|security|unlock|atm|card|bank|login)\s+(?:pin|passcode|code)|passcode)\b\s*(?:(?:is|equals)\s+|[:=]\s*)?\d{3,}\b(?!\.\d)/iu.test(text)) return true
  if (/\b(?:ssn|social security number|credit card(?: number)?)\b\s*(?:(?:is|equals)\s+|[:=]\s*)?\d/iu.test(text)) return true
  if (/(?:门禁码|门禁密码|安全码|PIN码)\s*(?:\d{4,}(?!位)|(?:是|为|[:：=])\s*["'“”]?[A-Za-z0-9]{4,}(?!位))/iu.test(text)) return true
  if (/验证码\s*(?:是|为|[:：=])\s*["'“”]?\d{4,}(?!位)/u.test(text)) return true
  if (/(?:信用卡号|银行卡号|身份证号)码?\s*(?:是|为|[：:=])?\s*\d/iu.test(text)) return true
  if (/(?:我|你|他|她)的?(?:血型|月薪|年薪|工资|薪资|病史|诊断结果)(?:是|为|[：:])/u.test(text)) return true
  if (/\b(?:my|his|her|their)\s+(?:blood type|(?:(?:annual|monthly)\s+)?salary|medical\s+history|diagnosis)\s*(?:is|was|[:=])\s*\S/iu.test(text)) return true
  if (/\bdiagnosed\s+with\s+(?:cancer|diabetes|depression|asthma)\b/iu.test(text)) return true
  return false
}

/** Catch only unmistakable single-turn overrides locally; leave nuanced classification to the LLM. */
export function explicitOneOff(text: string): boolean {
  return /(?:仅(?:限)?(?:本次|这次|今天|当天|本周|本轮|此轮|这一?次)|仅此一次|这次临时|本次仅|今天先|临时改用|暂时改用|仅在(?:本次|这次|今天|本周)|只限(?:本次|这次|今天)|(?:这次|本次)[\p{L}\p{N}_ -]{0,6}先)/u.test(text)
    || /\b(?:just this once|for this (?:turn|request|session|occasion|task|draft|shift) only|this (?:turn|time|request|session) only|for today only|today only|this morning only|only for (?:now|today|this (?:turn|request|session))|for now|temporarily (?:use|using|switch|route|routing))\b/iu.test(text)
}

/** Check limits on an explicit request before a model can omit them from its quote. */
function limitedDeclaration(scope: string): boolean {
  // A quoted argument occupies one position regardless of language. Dates and whole rules retain their scope.
  const text = scope.replace(/“[^“”\n]*”|"[^"\n]*"|\x60[^\x60\n]*\x60/gu, quote =>
    quote === scope || /^(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|[a-z]+day|tomorrow)$/iu.test(quote.slice(1, -1))
      ? quote.slice(1, -1) : '…')
  return explicitOneOff(text)
    || /\b(?:for the next (?:\w+ )?|(?:(?:use|switch to) \S+(?: instead of \S+)?|only) for (?:one|an?|\d+) )(?:minutes?|hours?|days?|weeks?|months?)\b/iu.test(text)
    || /\b(?:until|till)\s+(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|(?:mon|tues|wednes|thurs|fri|satur|sun)day|tomorrow)\b/iu.test(text)
    || /\b(?:for (?:this|the current) (?:release|task|turn|session|request)|(?:for the rest of the|this) (?:week|month|quarter)|for a limited time)\b/iu.test(text)
    || /(?:只此一次|(?:本次|这次)发布|(?:今晚|本月|本季度)改用|(?:截至|截止到?|有效至)\s*\d|到下个月为止|(?:为期|仅持续)\s*[\d一二三四五六七八九十]+\s*(?:分钟|小时|天|周|个月))/u.test(text)
}

/** Skip obvious pure questions and tiny greetings before calling the extraction LLM. */
export function isTrivialTurn(task: string): boolean {
  const trimmed = task.trim()
  if (!trimmed || trivialReply.test(trimmed)) return true
  return !/[，,。！.!；;：:\n]/u.test(trimmed.slice(0, -1)) && isQuestion(trimmed)
}

/** Decide whether a direct user turn is eligible for the memory selector/extractor. */
export function writeIntent(
  task: string,
  config: Pick<Config, 'autoExtract' | 'projectStatements' | 'teamStatements' | 'workflowStatements'>,
) {
  const statement = explicitDeclaration(task)
  // Acknowledgement instructions can be temporary independently of the declaration.
  const tail = statement?.tail
    .replace(/^(?:(?:仅|只限)?(?:这次|本次)[，,\s]*|(?:this time(?: only)?|just this once|for this (?:request|turn) only)[,\s]+)/iu, '')
  const confirmOnly = Boolean(tail && acknowledgements.some(pattern => pattern.test(tail)))
  const refused = declinesMemory(task, statement)
  const autoMode = Boolean(config.autoExtract || config.projectStatements || config.teamStatements || config.workflowStatements)
  if (statement && (limitedDeclaration(statement.quote || task) || (!confirmOnly && limitedDeclaration(statement.tail)))) {
    return { confirmOnly, mayWrite: false, limited: true }
  }
  // The opt-in extractor still evaluates ordinary statements and their duration.
  if (autoMode) return { confirmOnly, mayWrite: !refused && !isTrivialTurn(task) }
  const skipWrite = refused || (statement ? !statement.quote : explicitOneOff(task))
  const durable = (!!statement && !statement.needsDecision)
    || /以后|今后|一直|长期|永久|默认|记住|我偏好|我习惯|习惯是|约定为|优先|教训|踩(?:了)?个?坑|务必|每次|必须|总是|时(?:先|要|应|单独)|本项目(?:使用|用|采用|基于)/u.test(task)
    || /\b(?:always|never|remember|prefer|default|from now on|every time|we use)\b/iu.test(task)
  return { confirmOnly, mayWrite: !skipWrite && (!!statement || durable) }
}
