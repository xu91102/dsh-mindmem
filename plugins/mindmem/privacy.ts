/** Literal privacy safeguards shared by local clients. */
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

function refusesStorage(task: string): boolean {
  if (/(?:^|[.,!;?:：\n])\s*(?:(?:actually|but)[,\s]+)?(?:please\s+)?(?:cancel (?:that|this|my last) request|never mind|forget what I just said)\s*(?=$|[.,!;?\n])/iu.test(task)) return true
  if (/(?:^|[。！？，,；:：\n])\s*(?:算了|撤回刚才的请求|取消刚才的请求)\s*(?=$|[。！!，,；\n])/u.test(task)) return true
  if (/\boff[- ]the[- ]record\b|\bkeep (?:it|this|that) between us\b/iu.test(task)) return true
  if (/\b(?:please\s+)?forget\s+(?:this|that|it)\b/iu.test(task)) return true
  if (/\b(?:remember|store|save)\s+nothing\s*(?:$|[.,!?;)]|\b(?:about\s+(?:this|that|it)|from\s+this\s+(?:conversation|chat|session|message)|for\s+(?:later|future)|in(?:to)?\s+(?:your |my |our |project |long-term )?memor(?:y|ies)))/iu.test(task)) return true
  if (enRefusalMem.test(task) || enRefusalTarget.test(task)) return true
  if (/(?:请勿|不要|别|不用)(?:把它|将它)?(?:保存这段对话|保存到本地|记了|(?:记到|写入|写进)(?:项目|长期)?记忆)|(?:取消保存|撤回这条|忘掉我刚才说的)/u.test(task)) return true
  if (zhRefusalMem.test(task) || zhRefusalPut.test(task) || zhRefusalForget.test(task)) return true
  return false
}

/** Explicit refusals apply even when embedded in a later sentence of the same turn. */
export function declinesMemory(task: string): boolean {
  return refusesStorage(task) || task.split(/[。！？\n]|[.!?](?=\s|$)/u).some(refusesStorage)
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
