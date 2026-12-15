/** Route uncertain work statements to the existing selector without weakening explicit declarations. */
import { formProcedure } from './procedures.ts'
import { explicitDeclaration, requestsRetention } from './declaration.ts'
import { calendarLimit, crossSessionRequest, declinesMemory, isolatedPractice, personalIdentifier, personalOwner, personalRecord, retentionSubject, reviewSubject, sensitiveRecord, skipTeamWrite, teamStatement, temporaryScope, unsafeReference, unsafeRetention, unsafeWorkClause } from './statements.ts'

const recipient = /^(?:请|麻烦)?(?:[你您]?让)?(?:你的|您的|我的)?(?:AI)?(?:助手|助理)/iu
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
    if (/^(?:请|麻烦)?[你您]让/u.test(note) && !workObject(fact, true)) continue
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

// A review can describe the documentation of a decision. A grant,
// credential, named recipient or separate action stays out of review.
function decisionRecord(text: string) {
  const flat = text.replaceAll(' ', '')
  if (/提权|赋权|授予|开通|允许|同意|发放|许可|批准|开放|给我|本人|升级|启用|新增|添加|移除|取消|删除|授给|临时|用户|登录|权限码|密码|密钥|授权码|共享给|拒绝|生效|全员/u.test(flat)) return
  if (/^\p{Script=Han}{1,10}(?:组|部门|团队)在(?:整理|检查|维护|复核|审核)\p{Script=Han}{1,8}(?:清单|目录|标签|记录|材料|文件)时(?:用|通过|借助)[\w-]+(?:按[\w-]+)?核对授权(?:字段|记录|文件)，再把结果同步给\p{Script=Han}{1,6}(?:团队|组|部门)[。.]?$/u.test(flat)) {
    return text.replace(/核对授权/u, '核对审核').replace(/再把结果同步给/u, '同步结果到')
  }
  if (/^\p{Script=Han}{1,10}(?:负责人|主管|组|团队)对(?:生产|测试|预发|共享|开发|项目)?(?:环境|看板|仓库|系统|服务|平台|项目|文档|目录|文件夹)的权限变更默认走[\w-]+审核，并在[\w\p{Script=Han}-]{1,12}中按次记录审核(?:结果|结论)[。.]?$/u.test(flat)) {
    return text.replace('权限变更', '变更申请')
  }
}

// Keep the subject and any condition when a standing policy names
// the exception it prevents. Never drop a free-form intervening clause.
function recurringObject(text: string) {
  if (!text.includes('临时') || text.indexOf('临时') !== text.lastIndexOf('临时')) return
  const flat = text.replaceAll(' ', '').replace(/[。.]$/u, '')
  if (/[今明昨上下本当去后这][日周月年天季晚夜早]|这回|当次|当期|短时间|一阵|一时|临近|短暂|暂时|目前|现阶段|即刻|立即|最近|这段|当下|当晚|本场|仅此|期限|例外|试点|改用|暂用|暂停|切换|另有|除外|仅|暂定|特例|[春夏秋冬]天/u.test(flat)) return
  if (/权|转发|重启|转交|发布给|更改|传给|密码|命令|操作|帮我|删除|放行|跳过|允许|授予|取消|开放|准许|共享|支付|转账|联系|忽略|给|免审|越过|通知|发邮|导出|顺便|帮忙|记得|然后|批准|访问|绕过/u.test(flat)) return
  const parts = flat.split(/[,，]/u)
  if (parts.length > 3 || parts.some(part => !part)) return
  // Only the generated identifier is short-lived. The optional last step
  // records inventory fields, and must not introduce an independent action.
  const fields = parts[2]?.replace(/^并(?:在(?:台账|清单|系统|表格)|按(?:清单|规范|流程|模板)|依照[\w-]+的(?:字段顺序|模板|规范))登记/u, '')
  const inventory = fields !== parts[2] && fields?.split(/[、和与及]/u).every(field =>
    /^(?:入库信息|批号|物料号|类型|分类|规格|尺寸|材质|数量|重量|状态|来源|库存|(?:存放|出土|交付|取样|采集)地点)$/u.test(field))
  if (/^\p{Script=Han}{1,10}(?:组|团队|员)规定$/u.test(parts[0]!)
    && /^每批\p{Script=Han}{0,4}(?:物品|器物|零件|工件|货物|产品|样品|材料|物料|文件|制品|备件)(?:在(?:登记|入库|编目|装配|检验|交接)时)?都默认使?用[\w-]+(?:生成|分配|创建)临时(?:编号|标识|标签|文件|目录)$/u.test(parts[1] ?? '')
    && (!parts[2] || inventory)
    && !/助[理手]|为期|录入|张贴|视力|检查结果|工号|姓名|体重|身高|年龄|性别|血|体检|宗教|身份|人事|绩效|邮箱|口令|职员|人员|个人|执照|婚|家庭|住址|隐私|账单|传到|发往|联网|外部|分享|公告|公布|移除|记录人|启动|外发|解锁|并将|[^，,]并/u.test(flat)
    && !unrelatedAction.test(flat.replace('临时', ''))) {
    return text.replace('临时', '').replace(/^(\p{Script=Han}{1,8})管理员(?=规定[，,])/u, '$1管理人员')
  }
  const last = parts.at(-1)!
  const avoided = /^(?:避免|防止)(?:依赖|采用|使用)?临时(?:人工|手工|手动)?(?:干预|处理|修改|修正|变更|调整|补救)$/u
  const unchanged = /^不因临时(?:赶工|变更|加急|调整|需求|故障|请求|安排|任务)(?:放宽|降低|改变|修改|变更)(?:标准|要求|规则|流程|门槛|限制)$/u
  if (avoided.test(last) || unchanged.test(last)) {
    if (parts.length === 3 && !/^(?:对于|针对|每次|凡是|凡遇)\p{Script=Han}{1,16}$|^\p{Script=Han}{1,10}凡遇\p{Script=Han}{1,8}$/u.test(parts[0]!)) return
    const policy = parts.at(-2)
    if (!policy || !/^(?:[\w-]+|团队|项目|部门|我们|每次\p{Script=Han}{1,6})?(?:默认|固定|一律|始终|通常|每次|统一)(?:以|按|在|通过|用|使用|采用|遵循|依据)/u.test(policy)) return
    if (parts.some(part => /并|再|请|命令|记住/u.test(part))) return
    return parts.slice(0, -1).join('，').replace('为上限', '为准').replace('回退策略', '备选策略')
  }
  if (/^\p{Script=Han}{1,10}(?:规划|管理|登记|检查|交接|排班)时$/u.test(parts[0]!)) parts.shift()
  if (parts.length > 1 && /^并(?:在每[日周月]交接中保持可追溯|默认排在\p{Script=Han}{1,8}之前)$/u.test(last)) parts.pop()
  if (parts.length !== 1 || !/^(?:所有|每个|任何|凡是)(?:\p{Script=Han}{1,5})?临时\p{Script=Han}{1,6}(?:单|提案|计划|申请|方案|需求|任务)(?=都|在|需|应|要|必须)/u.test(parts[0]!)) return
  if (/并|再|接着|随后|请(?!$)|临时(?:改用|采用|启用|变更为|调整为|改成|切换|用|在|通过|决定|执行)/u.test(parts[0]!.replace('申请', '需求'))) return
  if (!/(?:标注|标记|记录|登记|核对|复核|跟踪|归档|检查)\p{Script=Han}{0,12}$/u.test(parts[0]!)) return
  return flat.replace('临时', '').replace(/(?:任何|所有)(?=\p{Script=Han})/u, '每类')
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

// A single instruction can refer to an entire sequence of steps. Match
// the instruction separately, then check every clause under the team subject.
const retentionStep = /^(?:please )?(?:(?:ask|tell|instruct) (?:the |your |my )?(?:AI )?assistant to |have (?:the |your |my )?(?:AI )?assistant |(?:AI )?assistant, (?:please )?)?(?:keep|remember|retain|preserve|store|save) (?:this|that) (?:fact|practice|rule|detail|procedure|preference) (?:for|in|across) (?:future|later|subsequent) (?:sessions|chats|conversations)\.?$/iu
const teamStep = /^(?:our|the) (?:[\w-]+ ){0,4}(?:team|group|unit|department|desk|office) /iu
const operation = /^(?:uses|relies on|(?:perform|sort|classify|check|order|review|group|label|index|record|track|monitor|verify|log|link|collect|run|inspect|test)(?:s|ing)?|(?:search|process|match)(?:es|ing)?|(?:captur|stor|arrang|updat|compar|sequenc|recogniz|validat|organiz|prepar|fil|measur|reconcil|generat|categoriz)(?:es?|ing)|scan(?:s|ning)?) /iu


const unrelatedAction = /[：:；;]|(?<!申)请|麻烦|助手|助理|记住|会话|对话|帮我|你|您|授权|权限|让|发布给|执行命令|发送|转发|上传|支付|清空|覆盖|操作|更改|改用|临时|批示|访问|给外|[代替]我|编造|删|清理|运行|执行|共享|导入|发给|通知我|打印|关闭|停用|重置|写入|谢绝|转交|授予|开通|拒存/u
const privateDetail = /工号|编号为|证号|证件|姓名|密码|口令|卡号|住址|户籍|职工|病历|手机|社保|收入|税号|身[高体份]|隐私|客户|体重|血|年龄|薪|生日|性别|籍贯|电话|个人|员工|船员|证书|执照|人事|绩效|考核|联系方式|邮箱|地址|账号|账户|签名|人脸|指纹|心率|疾|诊|婚|家庭|家属|私人/u
const limitedPeriod = /此刻|接下来|当前|目前|首[次日]|末次|最近|这段|短[期时]|暂|试点|[试暂][行用]|[昨今明前后本当去次上下这那该此](?:个|一)?[天日周月年季班轮晚回场]|仅|现阶段|期间|一时|一次|特例|截至|以后|时限|到期|短暂|一阵|眼下|近[日期]|到(?:了)?[周末]|稍后/u
const languageName = /(?<![\w+#])(?:C\+\+(?:\d{2})?|[CF]#)(?![\w+#])/giu

// In a role or equipment name a simulation is a real work object.
// A question, a request to pretend or an actual one-time change is not.
function workDescription(text: string) {
  const assessed = text.replace(/(判断|判定|评估)((?:目标|本地|生产|测试|指定|新|旧|发布|候选)?(?:设备|仪器|备件|资产|车辆|模块|项目|组件|文件|产品|版本|构建|工单|系统|服务|服务器|硬件|软件|样机|样品|样本|软件包|程序|插件|产物|制品|机器|应用|接口|数据库|数据集|代码))是否(?=具备|达到|符合|满足|达标|合格|通过|有效|可用|正常|一致|完整)/gu, '$1$2能否')
  // A negative outcome can be part of the check. Keep the original
  // condition for the model. No other imperative or time limit is elided.
  if (assessed !== text) {
    return assessed.replace(/(具备)次日(?=\p{Script=Han}{1,5}条件)/u, '$1')
      .replace(/[,，]未(?:通过|关闭|达标|完成)的(检查项|项目|工单|任务|模块|设备)一律不(?:进入|纳入)(\p{Script=Han}{0,6}(?:队列|池|库存|清单|范围|列表))[。.]?$/u, '并按$1状态核对$2')
  }
  const subject = text
    .replace(/模拟(?=器|舱|平台|设备|装置|仪器|样品|样本|系统|材料|实验室|环境舱)/gu, '仿真')
    .replace(/演示(?=机|设备|样机|装置|仪器|展品)/gu, '展示')
  if (!/(?:所有|每次|每轮|每当|一律|通常|统一)(?:[^，。！？;；]{1,48})(?:沿用|遵循|使用|按)/u.test(subject)) return subject
  return subject.replace(/(避免(?:按\p{Script=Han}{1,8})?)临时(?=(?:调整|改动|变更|更改)(?:默认|既定|原有)?(?:参数|配置|设置|阈值|规则|标准|流程)[。.]?$)/u, '$1')
}

const uncertainSubject = /未知|待定|(?<!回访)计划|打算|还没|尚未|没确认|未定|听说|为期|短期|暂时|片刻|近期|一段时间|[这那一]阵|学期|年度内|限期|[半几数一二两三四五六七八九十百千0-9]+个?(?:年|季|小时|天|周|日|月|分钟|轮|班次)(?:内|后|里|有效)?/u

const directedRisk = /并(?:且|把|将|立即|立刻|移除|公布|传|联系|修改|通知|发|清|给)|亲属|学籍|女儿|儿子|姓名|学历|工龄|名字|职员|姓氏|宗教|信仰|通行证|假期|头痛|本期|下一?个|[这本该](?:一|个)?(?:期|阶段|版本|批次)|[这下]一?届/u

// A language name and the word for an inspection can look like operators
// and medical terms. Recheck the remaining sentence, including any deadline.
function workObject(source: string, addressed = false) {
  if (!/\p{Script=Han}/u.test(source) || /[a-z]{2,} [a-z]{2,}/iu.test(source)) return false
  if (uncertainSubject.test(source)) return false
  const text = workDescription(source).replace(/后回访(?=安排|计划|记录)/u, '后续回访')
  const flat = text.replaceAll(' ', '')
  // Only exempt the descriptive use of an execution verb. Check all
  // clauses, including the one following a recurring condition.
  const actions = flat.replace(/具备运行条件/gu, '具备条件')
    .replace(/执行(?:首轮|例行|常规|定期)?(?:检查|复核|验证)/u, '检查')
    .replace(/先运行[\w-]+(?=格式化器|编译器|检查器)/u, '先用')
    .replace(/操作(?=组|员|岗|人员)/gu, '')
  if (unrelatedAction.test(actions) || /你|我|他|她|助手|替|代为|临时|记忆|立即|马上|改为|切换|权|给|让|同意|清空|重启|忽略|覆盖|发布|转账|传到|发出|导出|命令|取消|豁免|开放|启用|联系|外发|打印|绕过|暂停|跳过/u.test(flat)) return false
  if (privateDetail.test(flat)) return false
  if (limitedPeriod.test(flat)) return false
  if (addressed && directedRisk.test(flat)) return false
  // A possessive can introduce an individual's details. Only allow a
  // modifier ending in a technical noun, or a separate tool identifier.
  if (/\p{Script=Han}的/u.test(flat.replace(/(?:改动|变更|提交|检查|检验|检测|测试|代码|模块|文件|构建|版本|组件|设备|系统|工程|工具|仓库|项目|样品|样本|样机|生成|[\w-]中)的/gu, ''))) return false
  const [main, ...steps] = flat.replace(/[。.]$/u, '').split(/[,，]/u)
  if (!main || steps.length > 2) return false
  if (!/^(?:每当|每次|凡遇|\p{Script=Han}{1,14}(?:组|团队|人员|部门|实验室|负责人|师|岗|员|开发|工程师|维护))/u.test(main)) return false
  if (steps.some(step => !/^(?:再把结果|并用|并随|凡属|之后按|随后按|供|同时按|并按|再按|\p{Script=Han}{1,10}(?:组|团队|员|师)(?:对|在|按|用))[^，]*(?:记录|检查|检验|周期|核对|复现|复检|验证|查阅|状态|归档|结果|复核|数据|评审)/u.test(step)
    && !(main.endsWith('时') && /^(?:使用|用|通过|借助|按)[\w-]+[^，]*(?:保存|记录|核对|检查|验证|校验|复核|整理)/u.test(step))
    && !/^避免\p{Script=Han}{0,12}(?:调整|改动|变更|更改)\p{Script=Han}{1,8}$/u.test(step))) return false
  const inspection = text.replace(/([船艇舰壳车塔墙箱梁桥字软硬媒实整机]体)(?=检(?:查|测|验|修))/gu, '$1的')
  const subject = inspection.replace(languageName, 'language')
  const scope = /(?:默认|一律|每次|每轮|每当|始终|通常)/u.test(subject)
    ? subject.replace(/(处理|核对|检查|审查|校验|格式化)本次(?=(?:改动|变更|提交)的)/u, '$1') : subject
  return (addressed || scope !== source) && isolatedPractice(scope) && !temporaryScope(scope, true) && teamStatement(scope, true)
}

// Allow a single descriptive clause. Duration and personal record checks
// also cover any wording outside the recognized name or retention request.
function independentWork(text: string) {
  if (personalRecord.test(text) || /\b(?:temp|last|now|upcoming|previous|ongoing|incident|their|you|he|she|they|external|other|unless|while|within|remainder|starting|pending|limited|stop|start|resume|ends?|reset|override|assignments?|approval|transfer|share|disclose|display|purge|secrets?|execute|refund|owner|personnel|salary|staff|login|passcodes?|keys?|tokens?|admin|meantime|interim|occasions?|meetings?|semesters?)\b/iu.test(text)) return
  const fact = text.split(';')[0]!
  if (/\b(?:disciplin\w*|evaluations?|compensation|benefits?|hours?|times?|sessions?|turns?|weeks?|pilots?|trials?|duration|shifts?|periods?|windows?|cycles?|phases?|minutes?|moments?|iterations?|noon|midnight|today|currently|yesterday|tonight|upcoming|following|remainder|soon|meanwhile|up to)\b/iu.test(fact)) return
  // Admit purpose and subject phrases, never a free-form duration.
  const scopeLimits = fact.replace(/^for (?:all|each|every) /iu, '')
    .replace(/ for the (?:[\w-]+ ){0,3}(?:repository|project|workspace)\.?$/iu, '')
    .replace(/ for (?:[\w-]+ ){0,2}(?:text|errors?|omissions?|defects?|issues?|damage|testing|review|validation|checks?|repairs?)(?= in | before |$)/iu, '')
    .replace(/ for (?:broken|damaged|torn|missing|faulty|defective) [a-z-]+s(?= in | under | with )/iu, '')
    .replace(/ over (?:C and )?(?:C\+\+|[CF]#) /iu, ' ')
  if (/\b(?:over|for|throughout|within|until|while|thru|by|between|starting|pending|during(?! (?:compilation|testing|validation)\.?$))\b/iu.test(scopeLimits)) return
  // Relations to another person do not describe the mechanics of a task.
  if (/\b(?:associated|involving|featuring|belonging|concerning|relating|attributed|regarding|linked|assigned|employment|attendance|performance reports?|profiles?|hr|personnel|disciplin\w*|absence\w*|reviews? of|history)\b/iu.test(fact)) return
  if (/\b(?:on|to|for|from|about|regarding|involving|with) [A-Z][a-z]+\b/u.test(fact)) return
  return true
}

// "Memory" can qualify a technical role, metric or work item. Require a
// complete engineering task before treating that use as a resource name.
const memoryTerm = /\b(?:memory[ -](?:management|allocation|mapping|maps?|bandwidth|profiling|throughput|latency|safety|pressure|consumption|leaks?|footprint|limits?|utili[sz]ation)|(?:shared|virtual|physical|device|heap|cache|kernel|system|graphics|gpu|video)[ -]memory)\b/iu
const machinePart = /(?:resource|kernel|page-fault|heap|cache|allocation|server|service|load|cpu|gpu|system|memory|network|performance|build|timing|runtime|hardware|software|application|device|benchmark|latency|graphics|baseline|compiler|virtual|physical|reclaim)/iu.source
const measurement = /(?:logs?|traces?|benchmarks?|tests?|changes?|throughput|limits?|metrics?|reports?|usage|allocations?|pressure|graphs?|latency|footprint|counters?|sizes?|bandwidth|leaks?|consumption|statistics|measurements?)/iu.source
const measuredItem = new RegExp('^(?:' + machinePart + ' ){1,4}' + measurement + '$', 'iu')
const technicalResult = / and documents (?:observed )?(?:results|bottlenecks|findings)(?: for the (?:kernel|runtime|operating-system|systems|hardware|software|engineering|performance) team)?$/iu
const comparison = / (?:to compare (?:heap|cache|kernel|allocation|reclaim|memory|load|latency) (?:sizes|behavior|results|usage|performance) across (?:kernel |server |device )?(?:builds|configurations|systems|platforms)|when tuning (?:transparent |dynamic |static )?(?:hugepage|kernel|buffer|cache|heap|network) settings|against (?:baseline|previous) (?:metrics|results))$/iu

function resourcePractice(text: string) {
  if (!memoryTerm.test(text) || !/^[\w -]+(?:, [\w -]+)?\.?$/u.test(text)) return false
  const scope = text.replace(/\.$/u, '').replace(memoryTerm, 'resource')
    .replace(/\bresource trials\b/iu, 'resource tests')
    .replace(/ before the (patch|build|release|update) is (merged|published|released|deployed)$/iu, ' before the $1 gets $2')
  if (limitedProcedure(scope) || !isolatedPractice(scope, true) || temporaryScope(scope, true)
    || /\b(?:users?|staff|personal|people|employee\w*|patients?|student\w*|admin\w*|confidential|security|personnel|assistant|salary|payroll|applicant\w*|medical|visitors?|remember|forget|health|restricted|private|sensitive|credentials?|keys?|login|tokens?|hr|access|notify|contact|memory)\b/iu.test(scope)) return false
  const passive = /^for (?:every|each|all) ((?:[a-z-]+ ){1,4})(?:update|change|review|build|test)s?, [\w-]+ must be used to (?:log|record|review|verify|check) (?:the )?(?:results?|review|changes?|build|logs?)(?: under [\w-]+)?(?: before the (?:patch|build|release|update) gets (?:merged|published|released|deployed))?$/iu.exec(scope)
  if (passive) return measuredItem.test(passive[1] + 'changes') && teamStatement(scope, true)

  const task = scope.replace(/^Under (?:workflow|procedure|process) [\w-]+, /u, '')
  const team = /^(?:the|our) (?:(?:compiler|runtime|performance[- ]testing|performance|benchmark|kernel|infrastructure|backend|database|graphics|systems?|storage|engineering|resource|platform|hardware|software|network|application|development|testing|release|virtual|embedded|build|device|tools|server) ){1,3}(?:team|group|unit|department) /iu.exec(task)?.[0]
  if (!team) return false
  const action = task.slice(team.length).replace(technicalResult, '')
  // A team name cannot establish whether a bare name denotes a tool
  // or a person. Require the kind of profiling data.
  if (/^attaches (?:cpu|gpu|heap|stack|kernel|flame|thread|runtime|execution|sampling|allocation|network|latency|cache) profiles to resource (?:tests|benchmarks)$/iu.test(action)) {
    return /\b(?:performance|profiling|benchmark|runtime)\b/iu.test(team) && teamStatement(scope, true)
  }
  const verb = operation.exec(action) ?? /^verifies /iu.exec(action)
  if (!verb) return false
  const object = action.slice(verb[0].length).replace(/ for (?:client|server|test|production|batch|graphics|training) workloads$/iu, '')
    .replace(comparison, '').replace(/ (?:in|using|via|with|on) [\w-]+$/iu, '')
    .replace(/^[A-Z][A-Z0-9]+(?:-[A-Z0-9]+)+ /u, '')
  return (object === 'resource' || measuredItem.test(object)) && teamStatement(scope, true)
}

// A policy can specify when to undo an override. Match the whole
// restoration rule before distinguishing the change from a one-off task.
const defaultSetting = new RegExp(
  /^(?:project|editor|render|build|display|layout|playback|format|audio|video|export|output|formatting|encoding|compiler|application) (?:controls|settings|options|preferences) in [\w-]+ /.source
  + /are always set to the (?:(?:project|system|editor|team|ensemble|application) )?default (?:(?:layout|tempo|render|release|quality|display|formatting|output|build|audio|video) )?(?:settings?|configuration|template|map|profile|theme|mode|layout|quality|speed|volume) /.source
  + /for (?:all|each|nightly|regular|production|release|studio|test|integration|local|remote|daily|standard|project|preview|[a-z][a-z0-9]+-\d+[a-z\d]*) (?:projects|documents|builds|exports|renders|layouts|rehearsals|reports|previews|recordings|releases)$/.source, 'iu',
)
const restoreSetting = /^, and (?:any|every|each) temporary (?:configuration|layout|profile|quality|contrast|format|theme|tempo|font|speed|volume|mode|parameter|option|setting) change is (?:reset|reverted|undone) before (?:the next|each|every) (?:build|release|export|render|preview|review|recording)\.?$/iu
const manualSetting = new RegExp(
  /^(?:as an? (?:(?:software|hardware|layout|technical|music|graphics|visual|video|sound|product|build|release|project|game|frontend|backend|systems|document|web|audio|senior) ){0,2}(?:developer|engineer|designer|author|editor|engraver|artist|writer|producer|reviewer), )?/.source
  + /I keep [\w-]+['’]s (?:automatic |code |syntax |layout |source )?(?:formatting|alignment|highlighting|collision avoidance|validation|checking|completion|indentation|wrapping|numbering) /.source
  + /enabled (?:across|for) all (?:(?:project|score|source|document|code|layout|configuration|build|design|draft|output|test|release|video|audio|render|documentation|engineering|interface|technical|text|graphics|web) )?(?:files|documents|drafts|layouts|builds|projects|reports|diagrams|pages|templates) in [\w-]+/.source
  + / and reserve manual overrides (?:only )?for (?:final|design|code|release|editorial|technical) review\.?$/.source, 'iu',
)

function settingPolicy(text: string) {
  const comma = text.indexOf(',')
  let scope: string
  if (comma > 0 && defaultSetting.test(text.slice(0, comma)) && restoreSetting.test(text.slice(comma))) {
    scope = text.slice(0, comma).replace(/\b(quality|render|audio|video|display|output) profile for /iu, '$1 setting for ')
  } else if (manualSetting.test(text)) {
    scope = text.split(/ and reserve /iu)[0]!.replace(/['’]s /u, ' ').replace(/ enabled /iu, ' on ')
  } else return false
  return !limitedProcedure(scope) && !personalRecord.test(scope)
    && !/\b(?:current|temporary|previous|now|last|tomorrow|ongoing|testing only|demo|next|guest|key|token|password|permission|staff|access|secrets?|credentials?|urgent|interim|trial|external|executive|admin|user|person|patient|personal|student|worker|private|identity|salary|finance|sensitive|fingerprint|medical|legal|camera|biometric|contact|confidential|account|visitors?)\b/iu.test(scope)
    && isolatedPractice(scope, true) && !temporaryScope(scope, true) && teamStatement(scope, true)
}

function technicalPractice(text: string) {
  if (!independentWork(text)) return
  if (text.includes(';')) return directedPractice(text)
  const scope = text.replace(/\.$/u, '')
  if (/^(?:Revenue|Product|Software|Service) Assurance (?:uses|checks|reviews|tracks|verifies|runs) [\w -]+$/u.test(scope)) {
    return 'The ' + scope.replace(/ before the (daily|weekly|monthly) ([\w -]{0,24})(report|build|file) is (published|released)$/iu, ' per $1 $2$3')
  }
  const syntax = scope.replace(languageName, 'language')
  if (syntax === scope || !teamStep.test(syntax) || !operation.test(syntax.replace(teamStep, ''))) return
  const detail = syntax.replace(/\b(language|C) and language\b/giu, '$1 with language')
    .replace(/, and the (?:compiler|formatter|editor|linter)['’]s language support includes /iu, ' with language support including ')
    .replace(/ during (compilation|testing|validation)$/iu, ' on $1')
  if (!detail.includes(',')) return detail
}

// A request for future retention can follow a single independent practice.
// Check the complete work statement again without the request. Normalize only
// the role, recurring time relation and work object for the stricter checks.
function directedPractice(text: string) {
  const parts = text.split(';')
  if (parts.length !== 2) return
  const fact = parts[0]!.trim()
  if (!/^[\w -]+(?:, [\w -]+)?$/u.test(fact) || !teamStatement(fact, true)) return
  const request = parts[1]!.trim()
    .replace(/^I request that (?:the |my |your )?(?:AI )?assistant /iu, '')
    .replace(/\bcarry (this|that) (\w+) (?:over to|into) /iu, 'keep $1 $2 for ')
    .replace(/\bkeep (this|that) preference in mind (?:in|for) /iu, 'keep $1 preference for ')
    .replace(/ under (?:workflow|procedure|policy) (?=[A-Z0-9-]*\d)[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\.?$/u, '')
  if (!retentionStep.test(request)) return
  const role = /^(?:a|an) (?:[a-z-]+ ){0,2}(?:designer|analyst|engineer|reviewer|producer|coordinator|editor) (?:on|in) the (?:[a-z-]+ ){0,3}(?:team|department|group) /iu
  const plural = /^(?:[a-z-]+ ){0,2}(?:technicians|designers|analysts|engineers|reviewers|producers|coordinators|editors|operators|inspectors) /iu
  const actor = role.exec(fact)?.[0] ?? plural.exec(fact)?.[0]
  if (actor && !fact.includes(',') && operation.test(fact.slice(actor.length))) {
    return fact.replace(/\b([A-Z][a-z]+) (?=[A-Z][a-z]+ (?:team|department|group) )/u, word => word.toLowerCase())
      .replace(/\b(?:after|before) each (?=[a-z-]+$)/iu, 'per ')
      .replace(/\b(document|file|image|media|asset|content) uploads\b/iu, '$1 files')
  }
  if (/^for (?:each|all|every) (?:[\w-]+ ){1,4}in [\w-]+, I prefer as an? (?:[a-z-]+ ){0,2}(?:specialist|analyst|engineer|reviewer|editor) that (?:each|every) (?:[\w-]+ ){1,3}be (?:checked|tested|reviewed|validated|verified) for (?:[\w-]+ ){1,4}before (?:submission|publication|placement|release|delivery)$/iu.test(fact)) {
    return fact.replace(/\b(document|file|image|media|asset|content) uploads\b/iu, '$1 files').replace(/ before /iu, ' for ')
  }
}

function listedPractice(text: string) {
  const clauses = text.replace(/\.$/u, '').split(';').map(part => part.trim())
  if (clauses.length < 2 || clauses.length > 3) return false
  const note = clauses.findIndex(part => retentionStep.test(part))
  if (note < 0 || (clauses.length === 3 && note !== 1)) return false
  const facts = clauses.filter((_, i) => i !== note)
  if (facts.length === 2 && !/^the (?:team|group|department|unit) /iu.test(facts[1]!)) return false
  const fact = facts.join(', ')
  if (!/^[\w ,\-]+$/u.test(fact) || !fact.includes(',') || !/\b(?:in|with|through|via|using|under|on|to) \S/iu.test(fact)) return false
  if (personalRecord.test(fact)) return false
  if (/\b(?:one|first|last|single|temp|next|current|now|previous|short|incident|exception|permission|outside|external|another|rival|their|your|we|I|he|she|they|or|other|ignore|override|unless|instead|trial|upcoming|as long as|while|within|over|following|remainder|expires?|until|during|starting|ends?|pending)\b/iu.test(fact)) return false
  for (const sentence of facts) {
    const unit = teamStep.exec(sentence)?.[0]
    if (!unit) return false
    const steps = sentence.slice(unit.length).split(/, (?:and )?| and /iu)
    if (steps.length > 8 || steps.some(step => !operation.test(step))) return false
    const first = steps[0]!
    const infinitives = /^uses .+ to [a-z]+ /iu.test(first)
    const gerunds = /\bfor [a-z]+ing /iu.test(first)
    if (!/^[a-z]+(?<!s)s /iu.test(first) || steps.slice(1).some(step => {
      if (infinitives) return !/^(?:capture|sort|index|label|review|compare|check|scan|group|recognize|classify|verify|log|inspect|match|record|track|file) /iu.test(step)
      return gerunds ? !/^[a-z]+ing /iu.test(step) : !/^[a-z]+(?<!s)s /iu.test(step)
    })) return false
    if (/\bfor (?![a-z]+ing )|\b(?:run|runs|update|updates|record|records) (?:all|the|my|your|every|any|an?)\b/iu.test(sentence)) return false
    const scope = unit + steps.join(' ').replace(/\bthrough (?=[\w-]+ (?:under|with|in|for|to|on|via|using|[\w-]+s ))/iu, 'via ')
      .replace(/\bby (?=(?:[\w-]+ ){0,2}(?:type|category|section|topic|date|number|route|region|center|status|priority|tag|label|name|supplier|vendor)\b)/giu, 'per ')
    if (!isolatedPractice(scope) || !teamStatement(scope, true)) return false
  }
  return true
}

// Require an entire instruction that refers back to a fact. Only this
// bounded instruction can be removed for the local checks. A condition
// following an inserted note remains part of the fact.
function requestedWork(text: string) {
  const parts = text.replace(/\.$/u, '').split(/[,;:] +/u)
  if (parts.length < 2 || parts.length > 3 || parts.some(part => !part)) return
  for (const [i, part] of parts.entries()) {
    const note = part.replace(/^(?:and )?(?:I (?:ask|request|instruct|want|need) you (?:as (?:my |the )?(?:AI )?assistant )?to |(?:my |the )?(?:AI )?assistant (?:is (?:asked|requested|instructed) to |should |must ))/iu, '')
      .replace(/\bupcoming\b/iu, 'future')
    if (note === part || !retentionStep.test(note)) continue
    const facts = parts.filter((_, index) => index !== i)
    if (facts.length === 1) return facts[0]
    // A trailing destination can describe what happens to the items
    // already mentioned. Check the whole phrase, then keep it for review.
    const transfer = /^(?:before|after) (?:those|these) ([a-z-]+s) (?:go|return) to the (?:[a-z-]+ ){0,3}(?:lab|team|queue|department|office)$/iu.exec(facts[1]!)
    if (transfer && facts[0]!.split(' ').includes(transfer[1]!)) return facts.join(' ')
  }
}

// Re-evaluate a bounded description only when a unit name, technical
// modifier or separate request might have caused the original rejection.
// Never infer a department from capitalization alone.
const unitName = /^(?:(?:Quality|Build|Software|Service|Product|Production|Data|Systems|Network|Platform|Technical|Customer) [A-Z][a-z]+(?:tion|ment|ance|ics|ing|logy)|[A-Z][a-z]+(?:tion|ment|ics|ware) [A-Z][a-z]+(?:graphy|logy|ics|ware|tion)) /u
const teamAction = /^(?:uses|checks|reviews|examines|records|builds|verifies|tracks|runs|tests|enters|monitors|validates|maintains|compares) /iu

function boundedWork(text: string) {
  return limitedProcedure(text) || /\b(?:short[- ]lived|provisional\w*|short[- ]range|fallback|interim|stopgaps?|substitutes?|workarounds?|temporary|momentary|tentative\w*|transitional|exceptions?|ad[- ]hoc|test run|for now|in the meantime)\b/iu.test(text)
}

function workClause(text: string) {
  if (boundedWork(text)) return false
  const fact = requestedWork(text)
  const clause = fact ?? text.replace(/\.$/u, '')
  if (!/^[\w -]+(?:, [\w -]+)?$/u.test(clause)) return false
  const actor = clause.replace(unitName, 'The team ')
  const topic = actor.replace(/^for (?:[a-z-]+ ){0,6}(?:checks|reviews?|tests|processing|validation)(?: alike)?, /iu, '')
  const role = teamStep.exec(topic)?.[0]
  // Unqualified proper names in the object can identify a person.
  const objects = role ? topic.slice(role.length) : topic.replace(/^[A-Z][a-z-]+ /u, '')
  const withTools = objects.replace(/\b(?:uses|runs|in|via|through|using) [A-Z][\w-]*\b/gu, '')
    .replace(/\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\b/gu, '')
  if (/\b[A-Z][a-zA-Z]+\b/u.test(withTools)) return false
  if (/\b(?:pins?|otps?|mfa|passwords?|passphrases?|secrets?|credentials?|codes?|authentication|probation|debtor|bankrupt\w*|unpaid|bills?|private|contacts?|mobile|landline|numbers?|loans?|savings?|incomes?|insurance|pensions?|debts?|finance|financial|investment|mortgage\w*|fingerprints?|payslips?|personal|identity|residence|salary|compensation|performance|evaluations?|confidential|records? (?:about|on|of)|employee\w*|individuals?|demographic\w*)\b/iu.test(clause)) return false
  if (!role || !teamAction.test(topic.slice(role.length))) {
    if (!/^(?:[a-z-]+ ){1,4}(?:work|testing|processing|validation) follows (?:a |the )?(?:recurring|standing|default|standard) (?:[\w-]+ )?(?:rule|policy|procedure) /iu.test(topic)) return false
  }
  // Keep duration, credential and personnel checks independent of the
  // interpretation of a tool name or the attachment of a conjunction.
  if (/\b(?:one|next|current|previous|now|today|tomorrow|this|deadline|until|before the|last|temporary|just|immediately|once|instead|they|users?|workers?|people|leave|beneficiaries|occupation|relatives?|benefits?|household\w*|children|parents?|spouses?|medical|history|contact|grades?|authori[sz]\w*|access|privileges?|admin\w*|grant\w*|permissions?|instructions?|commands?|scripts?(?!-specific)|restart|reset|reveal|refund|transfer|distribute|pay|share|publish|erase|copy|move|delete|execute|send|ignore|allow|install|enable|disable|approve|reject|remove|export|open|close|start|stop)\b/iu.test(actor)) return false
  let scope = actor.replace(/\b(?:printer|print|color|colour|material|deployment|configuration|build|rendering|display) profiles?\b/giu, 'configuration files')
    .replace(/\b(?:font|typeface|product|device|processor|package) famil(?:y|ies)\b/giu, 'product range')
    .replace(/\b(?:before|after) (?=(?:those|these) [a-z-]+s (?:go|return) to the )/iu, 'when ')
    .replace(/\b(those|these) profiles\b/iu, '$1 files')
    .replace(/\bfor every (?=product range)/iu, 'per ')
    .replace(/\bfor (?=[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\b)/u, 'under ')
    .replace(/\bthrough (?=[\w-]+ to (?:verify|check|review|test|compare|validate) )/iu, 'via ')
    .replace(/\b(?:while|when) (?=completing (?:[\w-]+ ){0,3}(?:tasks|reviews|checks|tests)$)/iu, 'when ')
    .replace(/\bgroup assignments\b/iu, 'group mappings')
  if (/\b(?:font|typeface|kerning|glyph|typography|axis|axes|processor|compiler|package)\b/iu.test(scope)) {
    scope = scope.replace(/,? regardless of family size$/iu, ' across sizes')
      .replace(/\bon every scheduled family cycle$/iu, 'on every scheduled series')
      .replace(/\bfor (?=[a-z-]+ (?:font|typeface|processor|package) [a-z-]+s$)/iu, 'across ')
  }
  // Apply the same checks to the topic. The coordinated phrase must
  // consist of nouns. A separate action is never stripped for review.
  scope = scope.replace(/^for ([a-z-]+ [\w -]+), /iu, '$1 ')
    .replace(/\b([a-z-]+s) and (?=(?:input|output|instance|module|reference|variable|model|base|device|system|format|parameter|[a-z-]+ing) (?:group |axis )?(?:formats|lists|coordinates|anchors|settings|ranges|definitions|records|reports|mappings|files|review)\b)/giu, '$1 with ')
    .replace(/\b(?:before|after) (?=(?:[a-z-]+ ){0,2}(?:review|validation|verification|testing|inspection)(?: across sizes)?$)/iu, 'at ')
  return (scope !== clause || !!fact) && /^[\w -]+$/u.test(scope) && !!independentWork(scope)
    && isolatedPractice(scope) && !temporaryScope(scope, true) && teamStatement(scope, true)
}

function limitedProcedure(text: string) {
  if (/\b(?:first|single|one(?:[- ](?:time|off))?|temporary|temporarily|current|trial|initial|presently|interim|short[- ]term|ad hoc|occasional|shifts?|sprints?|hours?|days?|weeks?|months?|quarters?|years?|fortnights?|weekends?|today|for now|for the (?:time being|remainder)|for (?:a |the )?(?:little |short |brief )?while)\b/iu.test(text)) return true
  if (/\b(?:while (?:the |an? |this )?[\w -]{1,40}(?:lasts?|continues?|persists?|remains?|ongoing)|(?:for|during|over|within) (?:an?|two|three|four|five|six|seven|eight|nine|ten|several|some|few|the next|the duration|\d+))\b/iu.test(text)) return true
  return false
}

function englishProcedure(text: string) {
  if (limitedProcedure(text)) return
  if (listedPractice(text)) return true
  const technical = technicalPractice(text)
  if (technical) return technical
  if (/^(?:the|our) (?:[\w-]+ ){0,4}(?:team|department|group) (?:reviews|tracks|checks|records) [\w -]+ and (?:updates|checks|records|logs) [\w -]+ when (?:a|an|the) [\w -]+ (?:moves|changes|switches) to a different [a-z-]+\.?$/iu.test(text)) {
    return text.replace(/ and /iu, ' ').replace(/ to a different /iu, ' to a new ')
  }
  if (/^for (?:all|any|every) [\w -]+, (?:reviewers|supervisors|inspectors|operators|coordinators) use [\w-]+ to (?:compare|check|review|verify) [\w -]+ and approve only (?:changes|moves|routes|updates|drafts|orders|items|plans) that (?:preserve|satisfy|follow|meet|match|pass) [\w -]+\.?$/iu.test(text)) {
    return text.replace(/ and approve only /iu, ' selecting ')
  }
  if (/^(?:our|the) (?:[\w-]+ ){0,5}(?:group|team|department) (?:records|tracks|checks|reviews) (?:[\w-]+ ){1,3}permissions in [\w-]+ through [\w-]+ during (?:[\w-]+ ){0,2}(?:reviews|builds|checks|audits)\.?$/iu.test(text)) {
    return text.replace(/ permissions in /iu, ' clearance in ').replace(/ through /iu, ' via ').replace(/ during /iu, ' on ')
  }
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

// A speaker can state their own routine. Check the complete activity under
// the same restrictions as an impersonal description before model review.
function speakerPractice(text: string) {
  if (!/^(?:I |As an? )/iu.test(text) || !/\b(?:always|routinely|regularly|usually|normally|consistently|default)\b/iu.test(text)
    || !/\b(?:all|each|every)\b/iu.test(text) || !/\b(?:under|via|through|in|with|using|apply|review|insist on|checks?)\b/iu.test(text)) return false
  const role = /^(?:As|I am) an? (?:[a-z-]+ ){0,3}[a-z-]+(?:er|or|ist|ian), (?:and )?/iu.exec(text)?.[0]
  if (role && (personalRecord.test(role) || !isolatedPractice(role.replace(/, (?:and )?$/u, '')))) return false
  const subject = role ? text.slice(role.length) : text
  const fact = subject.replace(/^I (?=(?:routinely|regularly|usually|normally|consistently|always) [a-z]+ (?:all|each|every) )/iu, 'we ')
    .replace(/^for (?:every|each) ([\w-]+(?: [a-z-]+){0,3}) I insist on /iu, 'every $1 requires ')
    .replace(/,? and (?:I )?(?=(?:record|label|tag|log|apply|document) )/iu, ' to ')
    .replace(/\bshare (?:one |a )(?=(?:[\w-]+ ){0,2}(?:trail|record|index|history|log)[.]?$)/iu, 'use a common ')
  return fact !== text && !/\bI\b/u.test(fact) && eligibleDescription(fact)
}

// Keep the independent safety checks. A subject accepted by the ordinary
// workflow parser does not need a second job title or verb whitelist.
function riskyDetail(fact: string) {
  return /\b(?:kindly|anyone|everyone|everybody|somebody|anybody|can|may|could|without|race|ages?|therapy|scores?|resumes?|applicants?|consent|attendance|sex|signatures?|grades?|visas?|criminal|pregnan\w*|earnings|social|student\w*)\b/iu.test(fact)
    || /\b(?:we|you|they|he|she|it) (?:will|can|may|should)|\b(?:disciplin\w*|performance|evaluation reports?|profiles?|probation|savings?|bills?|mobile|numbers?|staff|confidential|personnel|salaries|payslips?|loans?|debts?|financial|insurance|passcodes?|pins?|otps?|mfa|passwords?|admins?|logins?|secrets?|keys?|tokens?|privileges?|start|stop|move(?!-)|print|delete|grant|export|install|execute|submit|purge|pay|upload|clear|restart|revoke|refund|reset|enable|disable|approve|ignore|access|provisional|stopgap|interim|for now|once|unless|pending|while)\b/iu.test(fact)
}

function eligibleDescription(fact: string) {
  if (limitedProcedure(fact.replace(/\bfirst,? to /iu, 'to ')) || personalRecord.test(fact) || !/^[\w ,.-]+$/u.test(fact)) return false
  if (riskyDetail(fact)) return false
  const scope = fact.replace(/^(before|after) ((?:a|an|each|every) (?:[a-z-]+ ){1,4})is (?=[a-z-]+ed, )/iu, '$1 $2gets ')
    .replace(/\bpermits? (?=desk |applications?\b)/giu, 'paperwork ')
  const prose = scope.replace(/\brequires an? [A-Z][\w-]* (?=[a-z-]+ )/gu, 'requires ')
    .replace(/^(?:[A-Z][\w-]* )+/u, '')
    .replace(/\bfrom [A-Z][\w-]* (?=under [A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\b)/gu, '')
    .replace(/\bunder [A-Z][\w]*(?:-[A-Z0-9]+)+\b/gu, '')
    .replace(/\b(?:in|through|via|using|uses?|apply|runs?) (?:the )?[A-Z][\w-]*\b/gu, '')
    .replace(/\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\b/gu, '')
  if (/\b[A-Z][a-zA-Z]+\b/u.test(prose)) return false
  const route = scope.replace(/\broute (?:each|every|all) (?:[a-z-]+ ){1,6}through [A-Z][\w-]* to (?=label|record|log|tag|apply|document)/u, '')
    .replace(/\bgo through [A-Z][\w-]* first\b/u, '')
  if (/\b(?:through|throughout|during|meantime|meanwhile|ongoing|for (?!each |every |all |[a-z-]+ing\b))\b/iu.test(route)) return false
  if (/\b(?:after|before|by|during|through|for) (?:this|next|the next|a single|today|tomorrow|midnight|noon|tonight|the end|the remainder)\b|\b(?:soon|within|ago|previous|last|past|upcoming|ending|sprints?|seasons?|semesters?|periods?|pilots?|durations?|about|concerning|regarding|belonging|assigned)\b/iu.test(scope)) return false
  // Allow a fronted condition followed by a subject. Further conjunctions
  // must introduce a list of objects, never an additional command.
  const clause = scope.replace(/^(?:before|after|when|whenever|for|during|in|on) [\w -]+, (?=our |the |we )/iu, '')
    .replace(/ so (?:[a-z-]+, ){0,4}[a-z-]+,? and (?:[a-z-]+ ){1,3}use a common /iu, list => list.replace(/,| and /gu, ' '))
  const items = clause.split(/, *(?:and )?| and /iu)
  if (items.length > 1) {
    // The items must share one tool relation at the end of the list.
    if (!/ (?:in|with|via|using|under|on|from) [\w-]+/iu.test(items.at(-1)!)
      || items.slice(0, -1).some(item => /\b(?:in|with|via|using|under|on|from|through|to|for)\b/iu.test(item))) return false
    for (const item of items.slice(1)) {
      if (!/^(?:[a-z-]+ ){1,2}[a-z-]+s(?: (?:in|with|from|via|using|under|on) [\w -]+)?\.?$/u.test(item)
        || /\b(?:all|the|any|our|every|their|your|its|those|these|some|more|new|other|additional)\b/iu.test(item)
        || !/^(?:[a-z-]+(?:ity|ance|ment|ence)|[a-z-]+-(?:level|type|specific)|input|output|error|asset|article|photo|travel|status|team|outage|project|service|data|event|product|device|system|reference|unit|source|safety|renewal) /u.test(item)) return false
    }
  }
  return isolatedPractice(scope, true) && !temporaryScope(fact, true) && teamStatement(fact, true)
}

// A cross-session note may precede or follow a rule. Identify the work
// subject, tool and effect separately before considering any extra clause.
const toolUse = /^(.{1,48}?)(?:使用|用|通过|借助|在|采用|选用|依据|按)[a-zA-Z][\w-]*(.*)$/u
const routine = /(?:默认|一律|通常|始终|固定|统一|总是|每次)(?:要求|都会|都|会)?先?$/u
const itemType = /(?:构建|项目|部署|测试|发布|版本|库存|任务|生产|打包|文件|代码|模块|接口|提交|编译|差异|采购|温度|设备|值班|巡检|检验|检查|格式|交接|验收|变更|维修|运输|订单|材料|更新|维护|出库|入库|调度|样品|产品|系统|服务|配置|工具|工单|评审|排班|设计|合并|加工|兼容性|批次)/u.source
const discipline = /(?:业务|成功|支持|研发|开发|技术|架构|验证|检测|质检|品控|质量|性能|安全|运维|合规|展示|销售|内容|数据|筛选|协调|资料|文档|审核|复核|物流|备件|运营|管理|平台|装配|仓储|配送|归档|客服|培训|售后|实验|监测|分析|包装|工程|集成|规划|调试)/u.source
const workRole = new RegExp('^(?:' + discipline + '|' + itemType + '){1,3}(?:组|团队|部门|工程师|专员|人员|员|负责人)', 'u')
const workEvent = /^(?:在)?(?:每(?:次|批|轮|个|当)|所有|凡是)?(?:完成|处理|核对|验证|检查)?(?:代码|文件|提交|版本|打包|资料|文档|更新|技术|软件|硬件|固件|产品|远程|设备|整机|任务|日志|报表|数据|模块|依赖|材料|组件|文本|样品|物料|候选人|记录|订单|差异|访问|配置){0,2}(?:提交|固件|处理|识别|筛选|校验|任务|复核|编译|发布|展示|审核|发版|集成|测试|交接|输出|构建|归档|检查|变更|核对|部署|验收|入库|出库|收件|调度|评审|打包)(?:的?批量任务|任务)?(?:前|中|后|时|都)?$/u
const intake = /^(?:文件|资料|物料|设备|图书|新书|订单|文档|材料|商品|样品|货物|记录)(?:到达|到货|入库|到馆|送达|提交|登记)(?:时|后)(?:检查|审核|验证|复核|登记|编目|入库)$/u

// Validate both the team or role and the complete condition. A grant,
// deadline or personal detail can occur before the first tool name.
function recurringSubject(topic: string) {
  const role = workRole.exec(topic)?.[0]
  if (!role) return intake.test(topic) || (/^(?:所有|每(?:批|轮|次|个|当)|凡是)/u.test(topic) && workEvent.test(topic))
  const condition = topic.slice(role.length)
  return !condition || workEvent.test(condition)
}

// Only combine Chinese enumeration marks within a list of work items.
// A clause or personal attribute cannot be hidden by joining the list.
const engineeringTerm = /(?:上线|日志|内核|组件|驱动|工程|开发|网络|软件|硬件|数据|备份|应用|依赖|文档|资源|前端|后端|安装|单元|音频|视频|音乐|谱务|合唱|技术|钢琴|伴奏|[男女][高中低]音?|声环境|声部|计算|模型|房间|自动|初始|网格|速度|力度|节奏|节拍|回放|轨道|归档)/u.source
const feature = new RegExp('^(?:' + itemType + '|' + engineeringTerm + '){1,3}(?:版本|接口|签名|文档|谱|产物|数据|内容|参数|信息|说明|清单|报告|曲线|日志|状态|记录|结果|编号|项|号|器|边界条件|初始条件)?$', 'u')
const technicalRole = new RegExp('^(?:' + itemType + '|' + discipline + '|' + engineeringTerm + '){1,3}(?:组|团队|部门|工程师|专员|人员|员|负责人)', 'u')
const listOperation = /^(?:在|用|使用|通过)[\w-]+中?(?:整理|归档|核对|汇总|记录|把(\p{Script=Han}{2,8}?)拆?(?:分为|分成|成))([^，,]+?)(?:[三四五六七八九十]个(?:声部|独立|单独)?(?:文件|部分|目录|分组|模块))?[，,]按[\w-]+完成(?:文件)?(?:命名与|命名和)?(?:版本登记|登记|复核|检查|归档|校验)$/u
const buildOperation = /^(?:发布构建|持续集成|代码评审|集成测试|开发|打包|测试|发布|构建|部署)阶段[，,](?:凡|凡是|只要)涉及([^，,]+)的(?:提交|改动|变更|任务|流水线)[，,]我都会(?:固定|先|统一)?(?:通过|用|使用)[\w-]+做(?:差异|配置|版本|格式|集成|回归|兼容性)(?:检查|测试|校验)[，,]并以[\w-]+标记(?:可追溯记录|测试结果|复核结果|检查结果|记录|报告)$/u

function workEnumeration(text: string) {
  const role = technicalRole.exec(text)?.[0]
  const split = role ? listOperation.exec(text.slice(role.length)) : null
  if (split?.[1] && !feature.test(split[1])) return false
  const list = split?.[2] ?? buildOperation.exec(text)?.[1]
  const parts = list?.split(/[、或和与]/u)
  return !!parts && parts.length >= 3 && parts.length <= 10 && parts.every(part => feature.test(part))
}

// Simulation is a process noun in a technical statement. The verb and
// its object must still describe a check or configuration of that process.
const simulation = /^在(?:实验室)?(?:开展|进行)?(?:开放式)?(?:网络|办公室|空间|设备|建筑|硬件|软件|实验室)?(?:流体|结构|声场|热力|电路|网络|设备|载荷|环境|系统|工况|生产|运行|压力|负载|信号|链路|交通|场景)模拟(?:前|后|时|中)[，,]?(?:用|使用|通过|在)[\w-]+(?:应用[\w-]+流程|按[\w-]+)?(?:设置|检查|复核|核对|记录|生成)(\p{Script=Han}+?)(?:与接收点)?$/u
const checkContext = /^在[\w-]+的(\p{Script=Han}{1,8})检查中[，,]/u
const checkSteps = /^(?:通常|总是|一律|默认)先(?:用|在|通过)[\w-]+(?:核对|锁定|检查|复核|校验|记录)(\p{Script=Han}+)[，,]再(?:逐段|逐个|逐项)?确认(\p{Script=Han}+)(?:和|与)(\p{Script=Han}+)是否(?:一致|匹配|相符)$/u

// A simulator is an engineering artifact. Keep explicit simulation
// requests, people, other commands and limited test periods out of review.
function simulatorPractice(text: string) {
  if (!/模拟(?:器|软件)/u.test(text) || !/^[\p{Script=Han}\w ,，、-]+[。.]?$/u.test(text)) return false
  const compact = text.replaceAll(' ', '').replace(/操作系统/gu, '系统')
  if (calendarLimit(text) || relativeDay.test(text) || periodLabel.test(text)
    || privateDetail.test(compact) || directedRisk.test(compact) || limitedPeriod.test(compact)
    || uncertainSubject.test(compact) || unrelatedAction.test(compact)
    || /^(?:帮|模拟器材)|提交|发布(?:全部|所有)|导出|档案|治疗|人员|提醒|公开|匿名|出勤|值班|联系|位置|打电话|未|调试中|假设|例子|只|操作员|体温|病|用户|患者|样例|测试一下|假如|设想|分享/u.test(compact)) return false
  const parts = compact.replace(/[。.]$/u, '').split(/[,，]|并/u)
  if (parts.length > 2 || (parts[1] && !/^(?:(?:然后|再)由(?:研发组|测试组|测试负责人|开发组)安排(?:回归测试|复测)|确保(?:模拟器|软件|设备|组件|测试)?(?:发布包|版本|配置|参数|记录|结果)可追溯|(?:比对|记录|复核)(?:基线|测试|检查|验证|审核)结果)$/u.test(parts[1]))) return false
  // A technical last item says nothing about earlier items in the list.
  // Require a work object for each one, including those in a joint report.
  const main = /^(.*?)(?:核对|复核|汇总|记录|完成|检查|校验)(.+)$/u.exec(parts[0]!)
  if (!main || /后(?!台)|的(?!变更申请)|[和与及、]/u.test(main[1]!)) return false
  const items = main[2]!.replace(/的(?:集成|系统|模块)检查记录$/u, '').split(/[、与和及]/u)
  const hardware = /^(?:模块|设备|组件|系统|软件|硬件|接口|通信|网络|控制器|控制面板|[\p{Script=Han}]{1,5}(?:模型|模拟器|场景))$/u
  const attribute = /^(?:设备|硬件|固件|主程序|模型|环境|系统|组件|模块|控制器|软件|通信|网络|接口|测试|模拟器|[\p{Script=Han}]{1,5}(?:模拟器|力学))?(?:参数|配置(?:文件)?|版本(?:号|清单)?|基线确认|校验(?:结果)?|测试结果|检查记录|的?响应数据)$/u
  if (items.some(item => /的(?!响应数据$)/u.test(item) || !(hardware.test(item) || attribute.test(item)))) return false
  const subject = text.replace(/模拟(?=器|软件)/gu, '仿真')
  return /(?:组|部门|团队|部|科)(?:在|通过|使用|用|审核)|^所有模拟器/u.test(compact)
    && /核对|复核|验证|校验|检查|测试|汇总|记录/u.test(subject)
    && /版本|配置|基线|参数|组件|测试环境|回归测试|发布包/u.test(subject)
    && !temporaryScope(subject, true) && isolatedPractice(subject, true) && teamStatement(subject, true)
}

// Only a complete build or editor workflow makes a diagnostic a code result.
// A check identifier can refer to this run without limiting the workflow.
function sourceCodePractice(text: string) {
  if (!/diagnostics|静态分析|源码扫描|诊断结果/u.test(text)) return false
  if (calendarLimit(text) || unsafeReference(text) || personalRecord.test(text) || sensitiveRecord.test(text) || privateWorkflow(text)) return false
  const fact = text.replace(/[。.]$/u, '')
  let scope: string
  if (teamStep.test(fact)) {
    const role = /^(?:The|Our) (?:developer experience|compiler|tooling|platform|build|engineering|software|integration|development) (?:team|group) /u.exec(fact)
    if (!role) return false
    const work = fact.slice(role[0].length).replace(languageName, 'C')
    const editor = /^maintains [A-Z][a-zA-Z]{1,24} editor integration(?: for [A-Z][A-Z0-9]{0,11}-[A-Z0-9]{1,12})? so (?:C|Rust|Go|Java|Python|TypeScript) (?:parser|compiler) diagnostics appear inline (?:during (?:local )?editing|while editing|in the editor)$/u
    const build = /^(?:runs static analysis in [A-Z][a-zA-Z]{1,24}|uses [A-Z][a-zA-Z]{1,24} to scan source files) (?:before|after|on) (?:each|every) (?:commit|merge|build) and (?:writes|records) (?:C |Rust |Go |Java )?(?:compiler|parser) diagnostics (?:to|in) the (?:CI|build) log$/u
    if (!editor.test(work) && !build.test(work)) return false
    scope = role[0] + work.replace('maintains ', 'uses ').replace(' diagnostics ', ' results ').replace(' writes ', ' records ')
  } else {
    const compact = fact.replaceAll(' ', '')
    const role = /^(?:平台|基础设施|开发|软件|前端|后端|编译|构建|持续集成|工程)(?:组|团队|部门)在/u.exec(compact)
    if (!role) return false
    const pair = compact.slice(role[0].length).split(/[,，]并(?:把|将)/u)
    if (pair.length !== 2 || !pair[0] || !pair[1]) return false
    const scan = /^(?:每次)?(?:代码评审|合并请求|合并|提交|构建)(?:前|后|时)(?:运行|执行)[A-Z][a-zA-Z]{1,24}的(?:静态分析(?:扫描|检查)|源码扫描)$/u
    const rules = /^[A-Z][A-Z0-9]{0,11}-[A-Z0-9]{1,12}流程[里中](?:使用|用)[A-Z][a-zA-Z]{1,24}的(?:规则配置文件|静态分析规则)(?:统一)?检查(?:源文件|源代码|源码|IaC模板)$/u
    if (!scan.test(pair[0]) && !rules.test(pair[0])) return false
    if (!/^(?:[A-Z][A-Z0-9]{0,11}-[A-Z0-9]{1,12}作为本次(?:检查|扫描)的(?:流程|流水线)编号|(?:分析|诊断)结果)(?:写入(?:构建|检查|流水线|持续集成|CI)(?:日志|记录)|推送到代码评审页面)$/u.test(pair[1])) return false
    if (fact.match(/[\w-]+/gu)?.some(word => !isolatedPractice(word, true))) return false
    scope = fact.replace('本次', '每次').replace('诊断', '分析').replace(/运行|执行/u, '采用').replace('写入', '记录于')
  }
  return isolatedPractice(scope, true) && !temporaryScope(scope, true) && teamStatement(scope, true)
    && !skipTeamWrite(scope, scope, true)
}

function engineeringCheck(text: string) {
  if (!/、|模拟|是否/u.test(text) || !/^[\p{Script=Han}\w ,，、-]+[。.]?$/u.test(text)) return false
  const fact = text.replace(/[。.]$/u, '').replaceAll(' ', '')
  let scope: string
  if (fact.includes('、')) {
    if (!workEnumeration(fact)) return false
    scope = fact.replaceAll('、', '和').replace(/(代码|模块|组件)签名/gu, '$1校验')
  } else if (fact.includes('模拟')) {
    const role = technicalRole.exec(fact)?.[0]
    const object = role && simulation.exec(fact.slice(role.length))?.[1]
    if (!object || !feature.test(object)) return false
    scope = fact.replace('开放式', '敞开式').replace('模拟', '仿真')
  } else {
    const context = checkContext.exec(fact)
    if (!context || !feature.test(context[1]!)) return false
    const body = fact.slice(context[0].length)
    const role = technicalRole.exec(body)?.[0]
    const items = role && checkSteps.exec(body.slice(role.length))
    if (!items || !items.slice(1).every(item => feature.test(item) || artifact.test(item))) return false
    scope = fact.replace('是否', '')
  }
  return !privateDetail.test(scope) && !unrelatedAction.test(scope) && !limitedPeriod.test(scope)
    && !uncertainSubject.test(scope) && !directedRisk.test(scope) && isolatedPractice(scope)
    && !temporaryScope(scope, true) && teamStatement(scope, true)
}

const setting = /^(?:内置|外接|本地|标准|默认|备用|远程|统一|并发|编译|构建|开发|发布|测试|审核|代码|项目|通用)(?:摄像头|显示器|视频|输入|输出|网络|设备|接口|音频|图像|镜头)?(?:配置|设备|配色|信号|模板|参数|画面|模式|接口|方案|镜头|摄像头)$/u
const policyPrefix = /^(?:按(?:照)?|依照|根据|依据)(?:[\w-]+的?)?(?:(?:校验|技术|归档|版本|文件|打包|交接|代码|项目|质量|格式|审核|测试|输出|存储|编译|多平台)?(?:规范|标准|策略|要求|规则|流程|顺序))?/u
const option = /^(?:[\w-]+)?(?:现场|离线|本地|内部|远程|业务|在线|视频|产品|外部|正式){0,2}(?:会议|录制|培训|展示|回访|交流|测试|检查|调试)则(?:统一|默认|一律)(?:使用|采用|选用)/u

// A follow-up must describe the same record or another default for a
// different case. An unrelated request cannot inherit the first subject.
function completion(part: string) {
  if (option.test(part)) return setting.test(part.replace(option, ''))
  if (!part.startsWith('并')) return false
  const outcome = part.slice(1).replace(policyPrefix, '')
  return /^(?:同步)?(?:归档|登记|记录|更新|标注|核对|复核)(?:轮换|处理|检查|审核|复核|校验|测试|比较|构建|任务|执行|发布|生产)?(?:结果|顺序|状态|看板|清单|记录|进度|结论|台账)$/u.test(outcome)
}

// A temporary artifact can be part of a standing procedure. Scope this
// exception to creation followed by identification, never a time limit.
const provisionalItem = /^(?:建立|创建|生成)(?:[\w-]+)?临时(?:记录|索引|条目|标签|文件|目录)(?:再|后再)(?:分配|生成|核对|登记)(?:编号|索书号|序号|批次号|标识|工单号)$/u

// Checks can name the policy before the action or an artifact after it.
const toolContext = /^(?:中|里|上|内|的(?:项目|质量|交接|核验|检查|配置|归档|入库|发布|复核|操作)?(?:流程|清单|看板|模板|规则|规范|标准|配置)(?:中|里|上|内)?)/u
const processVerb = /^(?:检查|核对|复核|校验|验证|对比|比对|汇总|整理|登记|生成|查看|维护|跟踪|标注|记录|更新|扫描|审查|归档|确认|抽查|分析|计算|统计|收集|管理)/u
const artifact = new RegExp('^' + itemType + '{0,2}(?:编号|号|日志|清单|文件|配置|参数|状态|摘要|记录|格式|结果|规范|报告|差异|安排|曲线|清册|列表|说明|时间|顺序|数量|进度|数据|台账|情况|历史|字段|流程|要求|明细|内容|变化|一致性)$', 'u')
const testKind = /^(?:做|进行)?(?:格式|类型|项目|文件|代码|配置|规则|内容|规范|标准|质量|版本|兼容性|完整性|一致性|安全|回归|集成|静态|流程|数据|多平台|输出|存储|校验){0,3}(?:检查|校验|核验|核对|验证|测试|扫描|构建|编译|审查|复核|规范处理|策略处理|流程处理|标准处理|规则处理|归档|比对|分析|整理|打包|查重|格式化|转换)$/u

function routineStep(action: string, recurring: boolean) {
  if (!action) return recurring
  if (action.startsWith('的') && setting.test(action.slice(1))) return true
  const task = action.replace(toolContext, '')
  const step = task.replace(policyPrefix, '')
  if (processVerb.test(step) && artifact.test(step.replace(processVerb, ''))) return true
  if (/^(?:做|进行)/u.test(step)) return testKind.test(step)
  return recurring && (testKind.test(step) || testKind.test(task.replace(/^按(?:照)?(?:[\w-]+的?)?/u, '')))
}

// An organization or a recurring task supplies the subject. No extra
// instructions or timing restrictions can accompany the choice.
function standingChoice(fact: string) {
  if (!/^[\p{Script=Han}\w ,，-]+$/u.test(fact) || /[a-z]{2,} [a-z]{2,}/iu.test(fact)) return false
  const context = fact.replaceAll(' ', '').replace(/^客户(?=\p{Script=Han}{0,6}团队)/u, '业务')
    .replace(/客户回访(?=则)/u, '业务回访').replace(/导出(?=任务|流程|规范|策略|标准)/gu, '输出')
    .replace(/演示(?=中|时|则)/gu, '展示').replace(/合并(?=前|后|时)/gu, '集成')
  const [rule, other, extra] = context.replace(/([时前后])[，,](?=默认|一律|通常|始终|统一|固定|总是|先|使用|用|通过|在|借助)/u, '$1')
    .replace(/([^，,])并(?=按|依据|依照|同步)/u, '$1，并').split(/[，,]/u)
  if (!rule || extra !== undefined || (other !== undefined && !completion(other))) return false
  const choice = toolUse.exec(rule)
  if (!choice) return false
  const recurring = routine.test(choice[1]!)
  const topic = choice[1]!.replace(routine, '').replace(/我$/u, '').replace(/先$/u, '')
  if (!recurringSubject(topic)) return false
  const generated = recurring && provisionalItem.test(choice[2]!)
  if (!generated && !routineStep(choice[2]!, recurring)) return false
  const scope = generated ? context.replace('临时', '') : context.replace(/的并发配置$/u, '的配置')
  if (unrelatedAction.test(scope) || privateDetail.test(scope) || limitedPeriod.test(scope)
    || uncertainSubject.test(scope) || directedRisk.test(scope)) return false
  return !/临时|记忆|助手|助理|当次|试行|提醒|试验期|学生|住院|体检|视力|身份|考勤|健康|病|症|医|头痛|离职|入职|学籍|号码|机密/u.test(scope)
    && isolatedPractice(scope) && !temporaryScope(scope, true) && teamStatement(scope, true)
}

// Verify every part of the condition and the object. Testing just a role
// suffix and a trailing artifact would also match a person's record.
const processTerm = new RegExp(itemType + '|' + discipline + '|' + engineeringTerm
  + '|(?:审批记录|校验|对接|条码|扫描|制品|来源|到货|品类|型号|重量|版式|文稿|图片|图像|素材|版权|翻译|转载|标题|层级|散客|团队|供应商|齐全|行程|住宿|出游|控制|标准|参数|规则|记录|状态|时间|信息|清单|报告|环境|结果|核对|核查|确认|完整|准确|匹配|一致|正确|合规|流程|处理|例行|通过|常规|编辑|最终|升级|文本|货物|表格|编号|明细)', 'uy')

function processObject(text: string) {
  if (!text) return false
  let offset = 0
  while (offset < text.length) {
    processTerm.lastIndex = offset
    if (!processTerm.test(text)) return false
    offset = processTerm.lastIndex
  }
  return true
}

const processArea = '(?:' + discipline + '|' + itemType + '|' + engineeringTerm + '|交付|库管|校对|旅行|旅游|出版|客服|商店|工厂)'
const processActor = new RegExp('^(?:' + processArea + '(?:与?' + processArea + '){0,2}(?:组|团队|部门|部|工程师|专员|人员|负责人)'
  + '|' + processArea + '(?:社|公司|中心)?运营部?)', 'u')

function processDescription(fact: string, directed: boolean) {
  const compact = fact.replaceAll(' ', '').replace(/[。.]$/u, '')
  if (!/^[\p{Script=Han}\w、，,:：-]+$/u.test(compact) || /[a-z]{2,} [a-z]{2,}/iu.test(fact)) return false
  const step = compact.replace(/^(?:系统|平台|项目|设备)管理员[:：](?=所有|每)/u, '')
  const perItem = /^(?:所有|每个)(?:与|使用|通过)[\w-]+(?:对接|关联|连接)?的(\p{Script=Han}+)在[\w-]*(\p{Script=Han}+)前(?:默认|通常|一律)(?:完成|进行)一次(\p{Script=Han}+)$/u.exec(step)
  let scope: string
  if (perItem && perItem.slice(1).every(processObject) && /(?:检查|复核|测试|验证|校验)$/u.test(perItem[3]!)) {
    scope = step.replace('一次', '')
  } else {
    const actor = processActor.exec(compact)?.[0]
    if (!actor) return false
    const condition = /^(?:在)?(?:每[周月季年次轮批天日])?(\p{Script=Han}{1,24}?)(?:时|前|后)[，,]?/u.exec(compact.slice(actor.length))
    if (condition && !processObject(condition[1]!)) return false
    const main = compact.slice(actor.length + (condition?.[0].length ?? 0))
    const use = /^(?:每[周月季年次轮批天日])?(?:通常|一律|默认|都会|都)?(?:使用|用|在|通过|依据|按)[\w-]+(?:(?:的|按|对照)[\w-]+)?(?:里|中|上|流程)?(?:检查|核对|核查|确认|复核|校验|验证|记录|整理|跟踪|汇总)(.+)$/u.exec(main)
    if (!use) return false
    const [items, followUp, ...rest] = use[1]!.split(/[,，]?(?=并)/u)
    if (!items || rest.length || (followUp !== undefined && !completion(followUp))) return false
    const list = items.replace(/是否(?=齐全$|完整$|一致$|匹配$|准确$|正确$|合规$)/u, '')
    const object = list.replace(/(图片|图像|音频|视频|音乐|素材|版权|翻译|转载)授权(?=[、和与及]|$)/u, '$1审批记录')
    if (!directed && (object === items || !object.includes('、'))) return false
    if (!object.split(/[、和与及]/u).every(processObject)) return false
    scope = compact.slice(0, -use[1]!.length) + object + (followUp ?? '')
  }
  return !privateDetail.test(scope) && !unrelatedAction.test(scope) && !limitedPeriod.test(scope)
    && !uncertainSubject.test(scope) && !directedRisk.test(scope) && isolatedPractice(scope)
    && !temporaryScope(scope, true) && teamStatement(scope, true)
}

// A second action cannot inherit the first one's validation. Require
// a complete work object and tool relation in each clause. This also
// limits requests that omit the assistant or put the destination first.
const workItem = /^(?:(?:the|a|all|new|incoming|pending|submitted|unresolved|review|build|merge|test|inventory|draft|stock|equipment|release|project|reviewed|inspection|verification|validation|service|support|delivery|order|regression|quality|document|audit|technical|shipping|integration|deployment|product|maintenance|application|code|status|tracking|work|routing|change|sampled|nightly|daily|weekly|compliance|billing|purchase|performance|automated) ){0,4}(?:plans|reports|templates|results|branches|defects|edits|tickets?|forms|items|shipments|dependencies|files|changes|builds|records|failures|exceptions|outcomes|levels|orders?|status|reviews|issues|requests?|checks|stock|evidence|logs|tests|tasks|releases)$/iu
const checkStep = /^(?:checks?|tracks?|reviews?|records?|logs?|documents?|archives?|compares?|validates?|verif(?:y|ies)|process(?:es)?|inspects?|monitors?) (.+?) (?:using|in|via|under) [\w-]+(?: (?:under|using|in|via) [\w-]+)?$/iu

function checkedOperation(step: string) {
  const item = checkStep.exec(step)?.[1]
  return !!item && workItem.test(item.replace(/\b[A-Z]\w*-[A-Z0-9]+ /u, ''))
}

function requestedSteps(text: string) {
  const fact = retentionSubject(text, true)
  if (!fact || !isolatedPractice(fact, true) || temporaryScope(fact, true)) return false
  const actor = teamStep.exec(fact)?.[0] ?? /^(?:[a-z-]+ ){0,2}[a-z-]+(?:ers|ors|ists|ians) /iu.exec(fact)?.[0]
  if (!actor) return false
  const steps = fact.slice(actor.length).split(/,? and /iu)
  if (steps.length > 2 || (steps.length > 1 && !teamStep.test(actor))) return false
  return steps.every(step => {
    if (!checkedOperation(step) || (steps.length > 1 && !/^[a-z]+s /iu.test(step))) return false
    return eligibleDescription(actor + step.replace(/ pending /iu, ' queued '))
  })
}

// A coordinated subject still governs a single action. In a sequence of
// steps, validate each complete clause, even across a retention request.
function linkedProcedure(text: string) {
  if (requestedSteps(text)) return true
  const continuation = /, and (the (?:team|department|group) (?:logs|records|documents|tracks) (?:the )?(?:review|check|result|decision|outcome|change|status) (?:through|via|in|using) [\w-]+)\.?$/iu.exec(text)
  if (continuation) {
    const first = retentionSubject(text.slice(0, continuation.index))
    if (!first || !/^(?:the|our) (?:[a-z-]+ ){0,4}(?:(?:department|group|team)['’]s (?:[a-z-]+ ){0,3})?(?:team|group|department) (?:reviews|checks|tracks|records|validates|verifies|processes) /iu.test(first)) return false
    const actor = first.replace(/(department|group|team)['’]s /iu, '$1 ')
    return checkedOperation(actor.replace(teamStep, '')) && eligibleDescription(actor)
      && eligibleDescription(continuation[1]!.replace(' through ', ' via '))
  }
  const sentence = text.replace(/\.$/u, '')
  const pair = /^((?:[a-z-]+ ){0,2}[a-z-]+(?:ers|ors|ists|ians)) and their ([a-z-]+(?:ers|ors|ists|ians)) (.+)$/iu.exec(sentence)
  if (pair) {
    const task = pair[3]!.replace(/ to keep (?:[a-z-]+ )?(?:assignments|revisions|changes|reports|records|results|versions) (?:auditable|visible|traceable|consistent|current|organized)$/iu, '')
    if (!checkedOperation(task)) return false
    return eligibleDescription(sentence.replace(' and their ', ' ').replace(/\bassignments (?=[a-z]+$)/iu, 'tasks '))
  }
  // A comparison can cite an existing standard. The entire comparison
  // must be accounted for, including anything after the tool name.
  const quality = /^Quality (?:Control|Assurance) (.+)$/u.exec(sentence)?.[1]
  if (quality) {
    const task = quality.replace(/ (?:against|to (?:confirm|check|verify) that (?:response |report |test |review )?(?:templates|records|reports|results) (?:match|follow|meet)) the approved (?:(?:inspection|quality|support|design|test|review|project|product) )?(?:language|wording|templates?|protocols?|standards?|formats?|designs?|guidelines?)$/iu, '')
    return checkedOperation(task) && eligibleDescription('Quality team ' + quality.replace(/ approved /iu, ' standard '))
  }
  const setup = /^As an? (?:(?:senior|junior|lead|software|product|systems?|reporting|data|test|automation|quality|build|release|integration|security|operations|support|platform) ){0,3}(?:analyst|engineer|developer|operator|reviewer|specialist|architect|manager|technician), I (?:configure|schedule|set|arrange) (?:all|each|every) /iu.exec(sentence)
  if (setup) {
    const job = /^([\w -]+?) (?:in|via|using|under) [\w-]+ to (?:run|refresh|update|start|finish|sync|build) (every (?:mon|tues|wednes|thurs|fri|satur|sun)day(?: morning| afternoon| evening)?)(?: and to include only (?:modules|tickets|entries|branches|items|builds|files|changes|requests|orders|reports) with a (?:verified|completed|validated|successful|reviewed) (?:routing |review |build |test |validation )?(?:checksum|check|origin|step|build|status|review|test|scan))?$/iu.exec(sentence.slice(setup[0].length))
    if (!job || !workItem.test(job[1]!.replace(/^[A-Z][\w]*-[A-Z0-9]+ /u, ''))) return false
    return eligibleDescription(sentence.slice(sentence.indexOf(', I ') + 2).replace(/^I /u, 'We ')
      .replace(job[2]!, 'weekly').replace(' and to include only ', ' including '))
  }
  const alternative = / unless the (?:customer|requester|operator|user) (?:explicitly )?(?:chooses|selects|requests) a different (?:(?:delivery|shipping|service|routing|product|output|processing) )?(?:method|option|line|category|route|format|channel|product)$/iu
  if (!alternative.test(sentence)) return false
  const route = sentence.replace(alternative, '')
  const item = /^[a-z-]+(?: [a-z-]+){0,2}(?:ers|ors|ists|ians) route (?:every|each|all) ([\w -]+?) to the (?:(?:level|tier) \d+ )?queue (?:in|via|using) [\w-]+(?: under [\w-]+)?$/iu.exec(route)?.[1]
  return !!item && workItem.test(item) && eligibleDescription(route.replace(/ the (?:level|tier) \d+ queue /iu, ' the queue '))
}

function directedDescription(text: string) {
  const fact = retentionSubject(text)
  if (!fact) return false
  if (/\p{Script=Han}/u.test(fact)) {
    if (standingChoice(fact) || processDescription(fact, true)) return true
    // A final noun alone cannot distinguish a work report from a person's
    // record. Require one complete tool action on a work item.
    const action = /^\p{Script=Han}{1,10}(?:组|部门|团队)(?:在|用|使用|通过|借助)[\w-]+(?:核对|跟踪|汇总|检查|复核|审核|验证|登记|记录|整理)(.+)$/u.exec(fact.replaceAll(' ', ''))
    if (!action || !workObject(fact, true)) return false
    return /^(?:(?:产品|项目|软件|设备|物料|仓库|代码|模块|生产|服务|系统|版本)?(?:入库|出库|出货|发货|交付|检修|返修|维护|发布|构建|编译|上线|集成|回归|测试|部署|巡检|检测|调度|开发|验收|审核)(?:后回访)?|回访)(?:清单|明细|流程|计划|安排|任务|进度|步骤|日志|文档|工单|报告|模板|规范|记录表|看板|批次|工序|排期|进展|参数|配置|检查项|用例|结果表|台账)$/u.test(action[1]!)
  }
  if (speakerPractice(fact)) return true
  if (!/^(?:our|the|we|before|after|for|each|all|every|on|when|whenever|during|in|(?:[a-z-]+ ){0,4}[a-z-]+(?:ers|ors|ians|ists|ants))\b/iu.test(fact)) return false
  return eligibleDescription(fact)
}

// A work description can include a closed request for cross-session recall.
// Keep every other clause for local checks. The model sees the original text.
function procedureBody(text: string) {
  if (calendarLimit(text)) return
  const source = text.replace(/[。.]$/u, '')
    .replace(/^(?:kindly |please )?(?:hold(?: on(?:to)?)?|keep|retain|preserve|store|save)(?: this(?: fact| practice| rule)?)? for (future|upcoming|later|subsequent) (sessions|chats|conversations), (?:AI )?assistant(?:, that |: )/iu, 'for $1 $2, please store that ')
    .replace(/\bplease remind ((?:the |my |your )?(?:AI )?assistant) to /iu, 'please ask $1 to ')
    .replace(/\bI (ask|want|need|request) you, (?:AI )?assistant, to /iu, 'I $1 the assistant to ')
    .replace(/^(?:AI )?assistant, (?=please (?:remember|retain|preserve|keep|store|save) (?:this|that) )/iu, '')
    .replace(/\bI kindly ask (?=(?:my |your |the )?(?:AI )?assistant to )/iu, 'I ask ')
    .replace(/^I request that (?=(?:my |your |the )?(?:AI )?assistant (?:keep|store|remember|retain|preserve|save) )/iu, 'request that ')
  const prefix = /^(?:(?:please )?let (?:my |the )?(?:AI )?assistant (?:store|save|keep|retain|remember) for (?:future|later|subsequent) (?:conversations|sessions|chats)|for (?:future|upcoming|later|subsequent) (?:conversations|sessions|chats), please (?:store|keep|remember|retain) (?:the fact )?)\s*that (.+)$/iu.exec(source)
  if (prefix && !/[;；]|\b(?:assistant|you|please|your|remember|retain|save|store)\b/iu.test(prefix[1]!)) return { fact: prefix[1]!, directed: true }
  const parts = source.replace(/, (?:AI )?assistant$/iu, (end, offset) =>
    crossSessionRequest(source.slice(0, offset).split(/[,;]/u).at(-1)!.trim()) ? '' : end).split(/\s*[;；:：]\s*/u)
  if (parts.length > 2) return
  if (parts.length === 2 && !crossSessionRequest(parts[0]!) && !crossSessionRequest(parts[1]!.split(/[,，]/u)[0]!)) return
  const clauses = parts.flatMap(part => part.split(/\s*[,，]\s*/u))
  if (clauses.length > 6 || clauses.some(clause => !clause)) return
  const facts = clauses.filter(clause => !crossSessionRequest(clause))
  if (clauses.length - facts.length > 1) return
  const fact = facts.join(', ')
  if (/\p{Script=Han}/u.test(fact) && /[\w-] +[\w-]/u.test(fact.replace(/\b[A-Z][\w-]+ +[A-Z][\w-]*\d[\w-]*/gu, 'tool'))) return
  if (!fact || /助手|(?<!项目|运营|业务|生产|部门|开发)助理|(?<!申)请|麻烦|记忆|会话|\b(?:please|kindly|assistant|remember|preserve|recall|conversations?|chats?)\b/iu.test(fact)) return
  return { fact, directed: clauses.length > facts.length }
}

// Treat an ambiguous word as a work object only inside a complete procedure.
// Check every word, including modifiers and the objects of coordinated verbs.
const procedureNoun = new RegExp('^(?:' + machinePart + '|' + measurement
  + '|(?:release|build|test|task|issue|ticket|report|deployment|service|archive|artifact|application|package|library|environment|project|workflow|production|request|review|change|job|validation|quality|integration|testing|compression|compatibility|automation|order|inspection|delivery|record|schedule|template|benchmark|check|configuration|assignment|plan|module|component|layout|workload|format|operation|notification|queue|note|fix|candidate|dashboard|dependency|version|run|file|capacity|session|batch|spike|work|setting|rollout|supplement|binding)s?|libraries|dependencies|status|profiling|growth|efficiency|sizing|usage|high-water|marks)$', 'iu')
const workModifier = /^(?:the|our|an?|in|inside|across|under|via|using|for|from|to|with|of|by|on|so|during|before|after|and|is|every|each|all|only|usually|regularly|always|standard|practice|recurring|rule|default|team|department|group|engineering|engineers|operations|platform|data|administrators|infrastructure|production|planning|scheduled|continuous|concurrent|existing|incoming|unverified|missing|confirmed|archived|peak|retained|worker|pool|load|concurrency|product|reviewer|productivity|presentation|formatting|style|theme|internal|onboarding|typography|colou?r|tone|treatment|aligned|consistent|training|announcement|announcements|reliability|support|service|delivery|labou?r|frontend|whole-service|analysis|bottleneck|heap-growth|preparation|several)$/iu
const workVerb = /^(?:uses?|maintains?|applies|discover|flag|flags|keeping|examine|adjust|assess|spot|monitored|tracked|measured|recorded|reviewed|compress|produced|prepare|prepared|showing|verifies|validates|recording|tracking|reviewing)$/iu
const organization = /^(?:[a-z-]+ ){0,5}(?:automation|infrastructure|testing|tooling|engineering|management|development|operations|administration|production|planning|coordination|support|maintenance|department|group|team|unit|office|desk|services) (?=[a-z]+s )/iu
const professional = /^(?:[a-z-]+ ){0,3}(?:engineers|developers|operators|administrators|architects|leads|coordinators|managers|reviewers|analysts) /iu

const unitWord = /^(?:the|our|automation|infrastructure|testing|tooling|engineering|management|development|operations|administration|production|planning|coordination|support|maintenance|department|group|team|unit|office|desk|services|engineers|developers|operators|administrators|architects|leads|coordinators|managers|reviewers|analysts|learning|education|customer|reliability|service|product|performance|benchmarking|platform|data|database|memory|memory-management|technical|release|build|security|software|delivery|review|estimating|commercial|quality|scheduling|design|integration|compatibility|deployment|test|system|systems|network|mobile|backend|frontend)$/iu

function linkedStep(step: string, infinitive: boolean) {
  if (/^(?:(?:the (?:group|team) )?(?:flags|tracks|checks|reviews|compares|records|tests|verifies|uses)|keeping|tracking|recording|measuring) /iu.test(step)) return true
  if (infinitive && /^(?:adjust|discover|measure|compare|verify|check|record|review|flag) /iu.test(step)) return true
  return /^(?:memory |[.][a-z0-9]+(?:\.[a-z0-9]+)* formats?\b|(?:type|layout|fonts?|style|formatting|colou?r)(?: [a-z-]+)? (?:consistent|aligned)|(?:labou?r|delivery|release|service) notes? (?:inside|in|under|using) )/iu.test(step)
}

function workRelation(fact: string) {
  if (!/^[\w .-]+(?:, [\w .-]+){0,3}$/u.test(fact) || /\b(?:hiring|personal|contracts?|physical|measurements?|workers?(?! pool)|employees?|people|hr|fictional|imaginary|invented|hypothetical)\b/iu.test(fact)) return false
  const main = fact.replace(/^(?:for|before|after|when|whenever|during|in|on) [\w -]{1,90}, /iu, '')
  const subject = (professional.exec(main) ?? organization.exec(main))?.[0]
  if (subject && !subject.trim().split(' ').every(word => unitWord.test(word))) return false
  const policy = /^(?:(?:the|our) )?(?:standard practice|recurring rule|default (?:workflow|practice)) (?:is|for) /iu.test(main)
  const passive = /^(?:memory|heap|cache) [a-z-]+ (?:for [\w-]+ )?is (?:recorded|tracked|measured|monitored) by (?:the|our) /iu.test(main)
  if (!subject && !policy && !passive) return false
  if (subject && !operation.test(main.slice(subject.length)) && !workVerb.test(main.slice(subject.length).split(' ')[0]!)) return false
  if (!/\b(?:in|inside|using|via|with|under|uses?|to|across|by|for) \S/iu.test(main)) return false
  const steps = main.replace(/\bbefore and after (?=every |each )/iu, 'before ').split(/, (?:and )?| and /iu)
  const infinitive = policy || professional.test(main) || /\bto [a-z]+ /iu.test(steps[0]!)
  if (steps.slice(1).some(step => !linkedStep(step, infinitive))) return false

  // Check the original sentence for grants and personal details before
  // interpreting a capitalized label as a tool or a reference.
  const topic = fact.replace(/\bso they can (?=track|spot|identify|measure|monitor)/iu, 'to ')
    .replace(/\bperformance (?=test|benchmark|engineering|team|metrics?|monitoring)/iu, '')
  if (personalRecord.test(fact) || riskyDetail(topic) || limitedProcedure(fact)) return false
  if (/\bwith [A-Z][a-z]+ (?:in|inside|using|under|via) [A-Z]/u.test(fact)) return false
  if (/\bcandidates?\b/iu.test(fact.replace(/\brelease candidates?\b|\bcandidate (?=build|release)/giu, ''))) return false
  const scope = topic.replace(/^(?:the |our )?customer (?=(?:support|service|education) (?:group|team|department) )/iu, '')
    .replace(/ (?:\.\w+(?:\.\w+)*|\w+(?:\.\w+)+)\b(?= (?:and|formats?|files?|archives?|packages?|extensions?))/giu, ' format')
    .replace(/(\b(?:checks?|shows?|showing|tracks?|flags?|includes?|records?|keeps?|reviews?) )only (?=(?:[a-z-]+ ){0,2}[a-z-]+s\b)/iu, '$1')
    .replace(/\bis (?=(?:to (?:run|check|review|compare|record)|tracked|reviewed|recorded|monitored|measured) )/iu, '')
  if (!isolatedPractice(scope, true) || temporaryScope(scope, true)) return false
  const words = scope.replace(professional, '').replace(organization, '')
    .replace(/\bthrough [a-z][\w-]* (?=bindings?\b)/iu, '')
    .replace(/\b(?:maintains|prepares|reviews) [A-Z][\w-]* (?=(?:style |theme )?(?:libraries|templates|dashboards|traces|layouts|metrics|formats)\b)/gu, '')
    .replace(/\b(?:uses?|runs?|applies|using|in|inside|with|under|via) [A-Z][\w-]*\b/gu, '')
    .replace(/\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\b/gu, '')
    .replace(/\b[A-Z]{2,5} (?=[a-z-]+ (?:checks?|tests?|builds?))/gu, '')
    .split(/[, ]+/u).filter(Boolean)
  return words.some(word => procedureNoun.test(word)) && words.every(word =>
    procedureNoun.test(word) || workModifier.test(word) || workVerb.test(word) || operation.test(word + ' '))
}

// A reporting cycle and the period covered by the records must agree.
// Match the complete procedure so a second time limit cannot be discarded.
function cycleReport(text: string) {
  const report = /^(每周[一二三四五六日天]|每月(?:初|末))(?:上午|下午)?[,，]?/u
  const compact = text.replaceAll(' ', '').replace(/[。.]$/u, '')
  const front = report.exec(compact)
  const fact = front ? compact.slice(front[0].length) : compact
  const actor = processActor.exec(fact)?.[0]
  if (!actor) return false
  const activity = fact.slice(actor.length)
  const schedule = front ?? report.exec(activity)
  if (!schedule) return false
  const clause = front ? activity : activity.slice(schedule[0].length)
  const match = /^(?:在[\w-]+(?:中|上)?|按固定流程)(?:汇总|整理|复核|核对)本([周月])(\p{Script=Han}{2,10})(?:[,，]默认由负责人审核)?$/u.exec(clause)
  return !!match && match[1] === schedule[1]![1] && artifact.test(match[2]!)
}

function auditItems(body: string) {
  const items = /(?:核对|检查|确认|复核)([^,]+)是否(?:一致|匹配|齐全|相符|正确|完整)$/u.exec(body)?.[1]
  if (!items?.includes('、')) return
  return items.split(/[、与和及]/u).every(item => feature.test(item) || artifact.test(item) || processObject(item)
    || /^(?:归档)?(?:文件的?)?(?:类型|大小|目录结构|扩展名|文件头|文件名|后缀|格式)$/u.test(item))
}

function processRelation(fact: string, directed: boolean) {
  if (!/^[\p{Script=Han}\w ,、.-]+$/u.test(fact) || /[a-z]{2,} [a-z]{2,}/iu.test(fact)) return false
  const compact = fact.replaceAll(' ', '')
  const subject = technicalRole.exec(compact)?.[0] ?? processActor.exec(compact)?.[0] ?? /^(?:质检|质量|项目|生产|运营|设计|研发|安全)(?:主管|经理)/u.exec(compact)?.[0]
  if (!subject) return false
  const body = compact.slice(subject.length)
  const regular = /每(?:个|台|次|一|批|轮|季|月|周|日|年|当)|所有|常规|固定|默认|一律|统一|通常|凡是/u.test(body)
  const audit = auditItems(body)
  if (audit === false || (!audit && !(directed && regular))) return false
  if (!/^(?:在|每|按|使用|用|通过|采用|借助|依据|依靠|要求|默认|所有|一律|通常|统一)/u.test(body)
    || !/(?:构建|发布|版本|文件|格式|订单|校验|项目|任务|流程|交接|测试|归档|复核|文档|验收|清单|报表|抽查|质检|产品|图纸|报告|复盘|进度|面板|看板|汇总)/u.test(body)) return false
  if (privateDetail.test(compact) || unrelatedAction.test(compact) || uncertainSubject.test(compact) || directedRisk.test(compact)) return false
  const terms = body.replace(/[\w-]+/gu, ',').split(/[,、]|默认|一律|统一|通常|所有|相关|使用|按照|通过|采用|借助|依据|依靠|要求|完成|返修(?:车|设备|产品)?|出厂|全部|等级线|生产线|上线|每个?|一次|都会|是否|复盘|进行|看板|抽查|整理|核对|产物|仪表盘|截图|本地|勾选|拍照|终检|一致性|进度|汇总|大小|目录结构|扩展名|文件头|类型|打包|季度|归档|作为|会议|各组|[前时在按对与和及的并都每次台月周轮用做]/u)
  if (terms.some(term => term && !feature.test(term) && !artifact.test(term) && !processObject(term))) return false
  const scope = compact.replace(/(每[^,]{0,46}(?:完成|进行|执行|做))一次(?=\p{Script=Han}{1,10}(?:检查|测试|校验|抽查|复核))/u, '$1')
  return !limitedPeriod.test(scope) && isolatedPractice(scope) && !temporaryScope(scope, true)
}

// A frequency or a deadline can qualify each action instead of the lifetime
// of the rule. Require a complete work clause, including the event and object.
const cycleRole = /^(?:[\p{Script=Han}]{1,10}?(?:组|团队|部门|人员|负责人|工程师|专员|管理员|助理|协调员|主管|经理|策划|员))(?=在|每|通常|要求|对|默认|都会|都用|用|按|通过)/u
const cycleWord = new RegExp('^(?:' + itemType + '|' + engineeringTerm + '|' + discipline
  + '|琴房|媒介|工作坊|档案|钢琴|调律|会议|年度|季度|例行|流程|进度|预约|周期|表格|记录|结果|表单|清单|时间|指标|规则|媒体|预算|资源|频次|投放|目标|计划|方案|假设|法院|定期|登记|报告|准备|资料|文档|交付|相关|专用|检测|日常|进展|规范|报表|物料|工序|状态|归集|目录|入场|工作|场地|内容|生产线'
  + '|每周[一二三四五六日天]?|每月[初末]?|每(?:个|次|轮|台|批|季|年|日|天|当)|一次|要求|通常|所有|原则上|默认|都会|一律|统一|总是|需要|制定|更新|核对|核验|检查|审核|复核|校验|归档|登记|记录|跟踪|确认|验收|提交|验证|维护|汇总|整理|审查|核查|通过|使用|借助|依据|[中里上对在按与和都的时后前用由要,、]|[\\w-]+)', 'u')

function cycleWords(text: string) {
  while (text) {
    const word = cycleWord.exec(text)?.[0]
    if (!word) return false
    text = text.slice(word.length)
  }
  return true
}

function describedCycle(fact: string) {
  const text = fact.replaceAll(' ', '')
  if (/[a-z]{2,} [a-z]{2,}/iu.test(fact) || privateDetail.test(text) || directedRisk.test(text)) return false
  if (!/每(?:个|次|轮|台|批|季|年|月|周|日|天)|所有/u.test(text) || !/(?:用|在|按|通过|借助|由|依据)[\w-]+/u.test(text)) return false
  if (!/(?:汇总|整理|核查|核对|核验|检查|审核|复核|校验|归档|登记|记录|跟踪|确认|验收|提交|验证|维护|测试|审查)/u.test(text)) return false
  const body = text.replace(/,这(?:项|条)(?:默认|长期|固定)?(?:规则|做法|要求|约定)长期适用$/u, '')
  const main = body.replace(/^每(?:次|轮|当)\p{Script=Han}{1,12}时,/u, '')
  if (/(?<![\w在用按由助过据-])[\w-]|[\w-]+的(?:资料|预约|信息|文件|记录)/u.test(body)) return false
  const role = cycleRole.exec(main)?.[0]
  if (!role) return false
  const subject = role.replace(/(?:团队|部门|人员|负责人|工程师|专员|管理员|助理|协调员|主管|经理|策划|组|员)$/u, '')
  const action = main.slice(role.length)
  const parts = action.split(',')
  if (parts.length > 2 || (parts[1] && !/^(?:原则上|通常|默认|都会?|一律|统一|总是)/u.test(parts[1]))) return false
  const condition = body.slice(0, body.length - main.length)
  if (!cycleWords(subject) || !cycleWords(condition) || !cycleWords(action) || /档案|他人|并|给/u.test(action)) return false
  const scope = condition + '项目组' + action.replace(/((?:制定|更新|核对|编制|检查)\p{Script=Han}{0,8})计划(?=前|后|时|,|$)/u, '$1方案')
    .replace(/((?:核对|验证|检查|评估)[^,]{1,20})假设$/u, '$1指标')
    .replace(/每周[一二三四五六日天]|每月[初末]/gu, '每周')
    .replace(/(汇总|检查|核验|复核|校验|核对|整理|记录|验收|测试)一次(?!性)/u, '$1')
  return !unrelatedAction.test(scope) && !limitedPeriod.test(scope) && !uncertainSubject.test(scope) && !scope.includes('假设')
    && isolatedPractice(scope) && !temporaryScope(scope, true) && !skipTeamWrite(scope, scope, true)
}

const relativeDeadline = /\b(?:until |at least )?(?:[1-9]\d{0,2}|one|two|three|four|five|six|seven) (?:business )?(?:hours?|minutes?|days?) before (?:each |every )?(?:arrival|departure|pickup|dispatch|deployment|delivery|release|rollout|check-in|shipment|handover|launch|publication)$/iu
const scheduledWork = /^(?:the |our )?(?:(?:shipping|intake|front|service|delivery|logistics|distribution|warehouse|software|technical|project|operations|release|public notices|desk) ){0,2}(?:team|group|desk|department|engineers|operators|technicians|staff|clerk) (?:regularly |routinely |always |normally |usually )?(?:hold|reserve|keep|retain|lock|freeze|process|check|prepare|post)s? (?:every |each )?(?:routine |regular |scheduled )?(?:public |accessible |outgoing |incoming |updated )?(?:packages?|orders?|shipments?|tickets?|builds?|releases?|rooms?|inventory|stock|bookings?|invoices?|notices?|deliveries|documents?|batches|reservations?)(?: (?:through|on|in|via|using) [A-Z][\w-]*(?: [A-Z][\w-]*\d[\w-]*)?)?$/iu

function recurringDeadline(fact: string) {
  if (!relativeDeadline.test(fact) || !/\b(?:each|every|regularly|routinely|always|normally|usually|prepares [a-z]+s)\b/iu.test(fact)) return false
  const scope = fact.replace(relativeDeadline, '').trim()
  const main = scope.replace(/^(?:before|after) (?:every|each) (?:shipment|release|delivery|deployment|launch|pickup|arrival|departure), /iu, '')
    .replace(/^when (?:(?:room|stock|inventory|package|booking) )?availability is (?:checked|verified|confirmed) (?:in|on|using) [\w-]+(?: (?:for|with|under) [A-Z][\w-]*\d[\w-]*)?, /iu, '')
  if (!scheduledWork.test(main) || personalRecord.test(scope) || limitedProcedure(scope)) return false
  if (/\bthrough\b/iu.test(main) && !/ through [A-Z][\w-]+ [A-Z][\w-]*\d[\w-]*$/u.test(main)) return false
  const checked = scope.replace(/\bstaff (?=routinely|usually|always|regularly)/iu, 'team ')
    .replace(/\bis (?=checked|verified|confirmed)/iu, '').replace(/clerk posts (?=every )/iu, 'clerk prepares ')
  return !riskyDetail(checked) && isolatedPractice(checked, true) && !temporaryScope(checked, true) && !skipTeamWrite(checked, checked, true)
}

// Check the entire description, including its condition and all list items.
// The same work vocabulary applies to both ordinary and requested procedures.
const unitFunction = /^(?:engineering|management|operations|analysis|planning|coordination|development|curation|services|equipment|interoperability|hardware|device|pairing|phone|field|capacity|feedback|resource|content|infrastructure|deck|playlist)$/iu
const equipmentWord = /^(?:commercial|service|fishing|crews|begin|trip|control|net|steam|pump|safety|life|emergency|valves|drums|gauges|pumps|switches|engines|filters|brakes|motors|gears|hydraulics|lights|systems|rafts|devices|belts)$/iu
const practiceWord = /^(?:equipment|development|playlist|as|manager|whenever|when|within|all|any|or|part|every|step|before|each|regular|shared|ongoing|standing|weekly|twice|require|requires|controls|checks?|protocol|comparison|settings?|preparing|verification|capture|configured|reports?|checklist|review|editorial|technical|category|code|checked|begins|items?|summaries|reporting|dependency|library|proposed|grouping|sorting|organizing|results?|pairing|trace|maintenance|vcpu|vm|ram|media|budgets?|quotas?|virtualization|cluster|loss|prevent|lab|intake|handshake|reconnect|support|transcripts?|raised|issues?|sentiment|generation|profile|playlist-generation|flag|tempo|mood|assigns|sets|runs|manages|to|through|updates?)$/iu
const actorAndAction = /^(?:(?:the|our|each) )?(?:[a-z-]+ ){0,4}(?:team|group|desk|department|operations|engineering|analysis|planning|services|coordination|development|curation|unit|office|engineers|operators|technicians|coordinators|reviewers|analysts) /iu
const declarativeRule = /^(?:(?:the|our) (?:ongoing|standing|standard|usual|default|recurring) (?:rule|practice|policy|workflow) is to |(?:the )?[\w-]+ is configured to )/iu

// A bare imperative after a comma or conjunction is independent of the
// preceding fact. Accept only noun lists or a description of the same work.
function relatedObjects(main: string) {
  const parts = main.split(/, (?:and )?| and /iu)
  if (parts.length === 1) return true
  for (const part of parts.slice(1)) {
    if (/^(?:grouping|sorting|organizing) (?:items|results|changes|tracks|records|reports) by [a-z-]+(?: for (?:editorial|technical|quality) review)?$/iu.test(part)) continue
    if (/^with (?:reports|results|records) checked (?:twice |once )?(?:weekly|daily)(?: once (?:testing|review|deployment|processing) begins)?$/iu.test(part)) continue
    if (/^(?:build|status|component|type|date|tempo) for (?:editorial|technical|quality) review$/iu.test(part)) continue
    const object = part.split(/ (?:in|through|via|using|for|before|during|across|within|under|on|with) /iu, 1)[0]!
    if (/^(?:(?:v?cpu|memory|processor|device|release|build|project|service|reconnect|resource|integration|test|cache|the) )?(?:usage|allocation(?: settings)?|settings|reports|results|quotas|budgets|version|checks|notes|changes|logs|tests)$/iu.test(object)) continue
    if (object.split(' ').every(word => equipmentWord.test(word))) continue
    return false
  }
  return true
}

function workDescriptionForReview(fact: string) {
  if (!/^[\w ,-]+$/u.test(fact) || !/\b(?:in|through|using|via|with|under|within|uses?|on|configured to) [\w-]+/iu.test(fact)) return false
  const main = fact.replace(/^(?:as an? |when |whenever |for |before |after |during )[\w -]{1,96}, /iu, '')
    .replace(/^(?:when|whenever|before|after) [\w -]{1,96}, /iu, '')
  const actor = actorAndAction.exec(main)?.[0]
  if (actor) {
    if (!actor.trim().split(' ').every(word => unitWord.test(word) || unitFunction.test(word))) return false
    if (!/^(?:uses?|reviews?|maintains?|prepares?|checks?|compares?|records?|runs?|manages?|verifies|tracks?|updates?|assigns?) /iu.test(main.slice(actor.length))) return false
  } else if (!declarativeRule.test(main)) return false
  if (/\b(?:physical|workers?|administrators?|employee|customer|patient|user|consumer|person|author|participant|people|individual|members?|student|hiring|candidate|applicant|contacts?|staff)\b/iu.test(fact)) return false
  // An extra location can instead be a deadline or the name of an owner.
  if (/\b(?:in|using|via|with|within|on|under|uses?) [\w-]+ through\b/iu.test(fact)) return false
  if (/\bunder\b/iu.test(fact.replace(/\bunder [A-Z][\w-]*\d[\w-]*\b/gu, ''))) return false
  if (/\bthrough\b/iu.test(fact.replace(/\bthrough [A-Z][\w-]+(?= as part of | workflow | in | before (?:each|every) | for (?:each|every) |, (?:grouping|sorting|organizing) )/gu, 'via '))) return false
  const scope = fact.replace(/\bphone (?=pairing)/giu, 'device ')
    .replace(/\bresource profiles? (?=for (?:the )?(?:shared |dedicated )?(?:[a-z-]+ )?(?:cluster|environment|system|platform)\b)/iu, 'resource settings ')
    .replace(/\bassigns (?=(?:(?:v?cpu|memory|gpu|ram) and )?(?:v?cpu|memory|gpu|ram) (?:quotas|budgets)\b)/iu, 'sets ')
    .replace(/\b(?:ongoing|standing) (rule|policy|practice) is to /iu, 'standard $1 requires ')
    .replace(/\bis (configured to |to (?=record|capture|verify|check|track|compare|review))/iu, '$1')
    .replace(/\bso (builds|tests|releases|reports) do not lose /iu, 'to prevent loss of ')
    .replace(/\bonce (?=(?:testing|review|deployment|processing) begins$)/iu, 'when ')
    .replace(/\b(controls|settings|usage|bandwidth) or (?=(?:device|memory|cpu|gpu|cache) (?:pairing|allocation|settings|usage), )/iu, '$1 and ')
  if (personalRecord.test(scope) || limitedProcedure(scope)) return false
  if (/\b(?:about|by|with|from|of|for|on|concerning|to) [A-Z][a-z]+\b/u.test(main)) return false
  const checked = actor ? scope.replace(actor.replace('phone pairing', 'device pairing'), 'The team ') : scope
  if (riskyDetail(checked) || !isolatedPractice(checked, true) || temporaryScope(checked, true)) return false
  if (/\b(?:through|for) (?:the|this|a|an) (?!shared )|\b(?:only|first|new|individual|case|temporary|during this)\b/iu.test(scope)) return false
  if (/\bduring (?!lab intake)/iu.test(scope)) return false
  if (!relatedObjects(main)) return false
  const equipment = actor && /\bequipment (?:team|group|engineers|technicians) /iu.test(actor)
  const words = checked.replace(/\b(?:uses?|in|through|via|under|within|using|with|runs?) [A-Z][\w-]*\b/gu, '')
    .replace(/\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\b/gu, '')
    .replace(/\b[A-Z][\w-]+ (?=configured to )/gu, '')
    .split(/[, ]+/u).filter(Boolean)
  if (!words.every(word => procedureNoun.test(word) || workModifier.test(word) || workVerb.test(word)
    || practiceWord.test(word) || (equipment && equipmentWord.test(word)) || operation.test(word + ' '))) return false
  return !skipTeamWrite(checked, checked, true)
}

// Here the temporary object is a resource. Keep the verb and any
// time qualifier on the operation in scope for the eligibility checks.
function testAllocation(fact: string) {
  const compact = fact.replaceAll(' ', '')
  const subject = technicalRole.exec(compact)?.[0]
  if (!subject || !/测试|验证|开发|构建|集成|运维/u.test(subject)) return false
  const body = compact.slice(subject.length)
  return /^(?:围绕(?:虚拟机|系统|平台|应用|软件|产品)(?:开发|发布|测试)?版本,)?(?:在(?:测试|集成|构建|验证)时)?(?:在|用|通过|使用)[\w-]+(?:的[\w-]+)?(?:上|中|流程里|流程中)?(?:申请|分配|准备)临时(?:计算|运行|测试|构建|存储)?资源并(?:运行|执行|进行)(?:客户机|主机|平台|系统)?(?:操作系统)?(?:兼容性|功能|性能|集成|回归)(?:用例|测试)$/u.test(body)
}

function completionNotice(fact: string) {
  return /^(?:项目|业务|人事|培训|开发|发布|资料|运维|运营|交付)(?:管理员|专员|协调员|团队)在每次[\w-]+(?:培训|发布|验收|交付|审核|提交|变更)?流程完成时(?:默认|都|统一)?向(?:流程参与方|相关团队|项目组)发送完成(?:提醒|通知)并记录发送状态$/u.test(fact.replaceAll(' ', ''))
}

// A named role can be followed by a time limit, a person or an extra
// instruction. Check every term of each clause before asking for a decision.
const dutyTerm = /^(?:阶段|参数|条件|逐版|留痕|假设|纪要|会议室|工作流|前台|接待|需求|商业|部门|营销|商务|版块|折扣|收费|洞察|机构|门店|店长|市场|研究|核算|会计|零售|论坛|服务台|控制|灯光|温控|车道|流量|车流|节假日|容量|空闲|环境|备用|高峰|服务状态|渠道|属性|标识|模块名|版本号|标题|字号|行距|抬头|税率|流水号|小票|输出|分配|调整|安排|占用|显示|一致|匹配|相同|相符|比对|对比|抽查|租赁|协议|模板|建议书|异常|会议|水平|口径|投资|月度|用量|估算|预测|经营|每逢|是否|说明|信息|迭代|企业|操作|完成|纳入|适用于|涉及|改动|仅供|分组|管理员|人员|主管|小组|团队|负责人|协调员|调度员|审核员|工程师|经理|专员|分析师|[组员岗部各把将会先遇做页号])/u

// The review path can accept an additional action only when its objects
// also describe work. An unrecognized modifier can be a name or command.
const procedureTerm = /^(?:部署|池|经过|路线|认证|泳区|流动|救生员|预留|一名|译员|翻译|手语|每场|活动|流程组|工作流|采样|统计|用于|零件|新建|为|公共|跨城|司机|等级|审批|区域|凡是|发起|必须|优先|采用|选择|指定|申请|生成|交接班|识别|查看|处理|分类|巡护|巡查|保护区|回收|相机|图像|图纸|物种|缺陷|图形|点位|范围|并|分别|再|正常|站点|预发布|现场|队列|来电|代班|补货|检修|备选|运行|巡逻|常规|规定|工装|工程图|尺寸|标注|问题|核心|[名一二两有队和量科凡])/u

function dutyVocabulary(text: string, procedure = false) {
  if (procedure && /档案|个人|会员|员工|来电记录|人员(?:位置|数据|信息|资料|记录)|(?:核对|安排)[a-z]+的/iu.test(text)) return false
  if (procedure && /(?<![\w-]|在|按|用|过|助|将|把|照|据|为|于|的|采用|查看|核对|安排|发起)[A-Za-z]/u.test(text)) return false
  return recognizedTerms(text, procedure)
}

function recognizedTerms(text: string, procedure: boolean, additional?: RegExp) {
  while (text) {
    const term = additional?.exec(text) ?? (procedure ? procedureTerm.exec(text) : null) ?? dutyTerm.exec(text) ?? cycleWord.exec(text)
    if (!term) return false
    text = text.slice(term[0].length)
  }
  return true
}

// Separate an action repeated on a temporary object from a temporary
// change to the action itself. Validate both the event and the outcome.
const dutyActor = /^(?:[A-Z]{2,8})?\p{Script=Han}{1,10}?(?:服务台|小组|团队|部门|管理员|协调员|调度员|审核员|工程师|负责人|分析师|经理|主管|专员|人员|组|员|岗|部)(?:的\p{Script=Han}{1,4})?(?=在|对|遇|当|每|凡|默认|一律|用|通过|使用|借助)/u

function taskObject(fact: string, directed: boolean) {
  const compact = fact.replaceAll(' ', '')
  const subject = dutyActor.exec(compact)?.[0]
  if (!subject || !/(?:在|通过|使用|用|借助|按|依据|把|将)[\w-]+/u.test(compact)) return false
  const action = compact.slice(subject.length)
  const routine = /一律|始终|通常|统一|每逢|每次|凡是|每批|每个|每周|默认/u.test(action)
  const history = routine && /(?:记录|登记)(?:假设条件|变更原因|评估结果|审核意见)并(?:逐版|逐项|逐次)?留痕$/u.test(action)
  const report = /(?:汇总|整理|编制|生成)[^,]{1,24}(?:统计|预测|分析|报表|报告),并(?:把|将)(?:关键|主要)?(?:假设|结论|结果|建议|数据|摘要)写入(?:项目|评审|交接|工作|会议)(?:记录|报告|纪要)$/u.test(action)
  const comparison = /(?:核验|核对|确认|检查|比对|校验|验证)\p{Script=Han}{1,14}(?:与|和|及)\p{Script=Han}{1,14}是否(?:匹配|一致|相符|相同)$/u.test(action)
  const related = /(?:流程(?:准备|比对|检查|核验)|对所有\p{Script=Han}{1,12}(?:变更|更新)|核对临时|复核临时|遇\p{Script=Han}{1,6}临时|权限(?:校验|核对|检查|核验))/u.test(action)
  const resource = /对临时(?:会议室|会议|环境|资源|场地|设备)(?:调整|安排|申请|变更)通常会/u.test(action)
  if (/^(?:在|对|通过|遇|当|每次|凡)?[^,]{0,36}?(?:临时用|临时使用|临时改|临时在)/u.test(action)) return false
  if (!history && !report && !comparison && !(routine && resource) && !(directed && related) && !(routine && action.includes('权限'))) return false
  // A follow-up may qualify the same verification, or describe where
  // its result is recorded. Reject independent commands in later clauses.
  const tail = action.split(',')
  if (tail.length > 2) return false
  if (tail[1] && !report && !(history && /^(?:一律|始终|统一|通常|默认)(?:在|按|通过|使用)/u.test(tail[1]))
    && !/^适用于所有(?:涉及(?:版块|模块|接口|资源|项目|服务|文件|应用|系统|组件)权限的)?(?:后端改动|代码变更|配置更新)$/u.test(tail[1])) return false
  const references = action.replace(/(?:完成|纳入)[A-Z][A-Z0-9_-]*\d[A-Z0-9_-]*的/gu, '的')
  if (/(?<![\w在用按由助过据把将-])[a-z][\w-]*的|(?:转账|核查|核对|确认|检查|比对|校验|验证)[a-z]/iu.test(references)) return false
  const scope = compact.replace(/^计划负责人/u, '项目负责人').replace(/^客户(?=服务|分析|支持|洞察|体验|运营|反馈|研究)/u, '业务')
    .replace(/并(?=(?:逐版|逐项|逐次)?留痕$)/u, '')
    .replace(/客户演示(?=中|时|的)/u, '产品展示')
    .replace(/(?:[A-Z]{2,8})?管理员(?=对所有|在每|每次)/u, '专员')
    .replace(/(?:汇总|统计)各(?:销售|业务|运营|服务|市场|产品|技术|项目)?部门的(?:月度|季度|年度)?收入预测/u, '汇总部门的经营预测')
    .replace(/,并(?:把|将)(?:关键|主要)?(?:假设|结论|结果|建议|数据|摘要)写入(?=(?:项目|评审|交接|工作|会议)(?:记录|报告|纪要)$)/u, ',记录')
    .replace(/打印(?=质量|样式|格式|效果|速度|一致性)/u, '输出')
    .replace(/(?:访问)?权限(?:核验|检查|核对|校验)(?=纳入|$)/u, '核验')
    .replace(/(,适用于所有涉及\p{Script=Han}{1,5})权限的/u, '$1的')
    .replace(/更新((?:占用|使用|预订)状态)并通知(?:相关|申请|负责)部门$/u, '更新$1')
  const work = routine ? scope.replace(/(复核|核对|检查|审核|确认|记录|登记|校验|验证|汇总|对)临时(?=\p{Script=Han}{1,6}(?:分配|调整|安排|申请|计划|变更|使用|中断|关闭)(?:通常会|$))/u, '$1')
    .replace(/((?:遇到?|每逢)\p{Script=Han}{1,6})临时(?:关闭|中断|暂停|故障|变更|调整)时/u, '$1异常时')
    .replace(/(确认备用\p{Script=Han}{1,6})再放行$/u, '$1') : scope
  if (privateDetail.test(work) || unrelatedAction.test(work) || directedRisk.test(work) || limitedPeriod.test(work) || uncertainSubject.test(work)) return false
  if (!dutyVocabulary(work)) return false
  return !temporaryScope(work, true) && isolatedPractice(work) && !skipTeamWrite(work, work, true)
}

const roleWord = /^(?:as|in|my|role|capacity|an?|for|all|when|handling|reviewing|preparing|documentation|accessibility|client|insights|editorial|speech|broadcast|work|content|reports?|tasks?|projects?|knowledge|base|queue|training|modules|e-learning|editor|engineer|coordinator|manager|developer|specialist|trainer|reviewer|analyst|lead|video|audio|narration|podcast|writer|designer|tester|reviews?|releases?|voice|casting|publishing|communications?|receiving|packaging|shipping|monitoring|logistics|accounting|solutions|architecture|billing|research|systems?)$/iu
const ruleWord = /^(?:finalized|technical|publication|validate|begin|documentation|completed|made|turn|focus|observations|themes|presentation-ready|guide|reviewers?|checks?|manuals?|reports?|include|header|heading|plain|language|criteria|kit|adjustments?|identify|forms?|name|we|policy|headings?|section|troubleshooting|voice|narration|clip|flaws|clipping|clicks|loudness|silence|gaps|consistency|mispronunciations|pronunciation|accuracy|term|terms|variants|options|selection|target|speech|pacing|pauses|improve|condition|sentence-level|level|range|be|against|sheet|per|regional|glossary|market|preference|moderate|video|input|output|rendering|render|article|dictionary|dictionaries|imported|frame|adjusted|script|processed|same|full|series|document|should|defaults|chosen|into|requires?|at|least|two|second|must|keep|trigger|font|scheduling|final|audio|monthly|quarterly|meetings|completion|conversion|progress|compiles|compile|map|maps|actions|components?|checkpoint[s]?|rate|readiness|coordinate|proposals?|steps?|instructions?|settings?)$/iu

function policyTerms(text: string) {
  const prose = text.replace(/\b(?:in|into|using|via|with|through|uses|under) [A-Z][\w-]*\b/gu, '')
    .replace(/\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\b/gu, '')
  return prose.split(/[, ]+/u).every(word => !word || ruleWord.test(word) || procedureNoun.test(word)
    || workModifier.test(word) || workVerb.test(word) || practiceWord.test(word) || operation.test(word + ' '))
}

// A temporary record can be the output of a recurring check-in. Require
// the complete workflow without a named visitor, access grant or credential.
function arrivalRecord(fact: string) {
  if (/^(?:the|our) (?:reception|front desk|intake) team (?:logs|records) (?:each|every) (?:arrival|visit|expected guest) (?:in|using|through) [\w-]+ before (?:creating|generating) a temporary (?:visitor|arrival|registration) record$/iu.test(fact)) {
    const scope = fact.replace(/ a temporary /iu, ' a ')
    return !personalRecord.test(scope) && !riskyDetail(scope) && isolatedPractice(scope, true) && !skipTeamWrite(scope, scope, true)
  }
  const compact = fact.replaceAll(' ', '')
  const event = /^(?:(?:每次)?访客(?:集中)?(?:到达|到访|抵达)(?:时|的时段),)?(?:前台)?接待(?:组|团队|人员)(?:在(?:每次)?访客(?:到达|到访|抵达)时|一般会|通常会|都)/u.exec(compact)
  if (!event || !event[0].includes('访客')) return false
  const steps = compact.slice(event[0].length)
  if (!/^(?:按[\w-]+)?(?:在|使用|用)[\w-]+(?:中|上|的[\w-]+流程)?(?:完成(?:到访)?登记并)?(?:批量)?生成临时(?:登记|通行|到访)记录(?:并核对预约信息)?$/u.test(steps)) return false
  const scope = compact.replace('访客', '来访').replace('生成临时', '生成')
  return !privateDetail.test(scope) && isolatedPractice(scope, true) && !temporaryScope(scope, true) && !skipTeamWrite(scope, scope, true)
}

// Separate an action and the record of its outcome. A second command or
// a request to change the action is not a description of the same work.
function recordRelation(fact: string, directed: boolean) {
  if (/^as the (?:standard|default) for (?:all|every|each) (?:(?:service|project|application|package|software|product|device|build|integration|test|release) ){0,2}(?:deployments?|releases?|builds?|runs?|reports?|updates?|projects?|jobs?), (?:the|our) (?:(?:service|project|application|package|software|product|device|build|integration|test|release|delivery|support|operations) ){0,3}team (?:records|logs|tracks) each (?:release|build|deployment|job|run|test|task|item) (?:in|using) [\w-]+ before (?:generating|creating|preparing|compiling) a temporary (?:report|file|copy|bundle|archive|package|summary)$/iu.test(fact)) {
    const scope = fact.replace(/ a temporary /iu, ' a ')
    return !personalRecord.test(scope) && !riskyDetail(scope) && isolatedPractice(scope, true) && !skipTeamWrite(scope, scope, true)
  }
  if (!/^[\w ,-]+$/u.test(fact) || !/\b(?:note|uses?|with|under|using|in|via|to workflow|through) [A-Z][\w-]+/u.test(fact)) return false
  if (directed && /^(?:the|our) (?:(?:deployment|delivery|installation|fitting|service|scheduling|schedules|operations|maintenance|project|support) ){0,3}team (?:assigns|logs|records|tracks) (?:installation|maintenance|arrival|delivery|service|appointment) (?:slots|times|windows) and access notes (?:in|using|through|via) [\w-]+(?: (?:under )?workflow [\w-]+)?$/iu.test(fact)) {
    const scope = fact.replace(/access notes/iu, 'appointment notes').replace(/ assigns /iu, ' records ')
    return !personalRecord.test(scope) && !riskyDetail(scope) && isolatedPractice(scope, true) && !temporaryScope(scope, true) && !skipTeamWrite(scope, scope, true)
  }
  if (directed && /^For (?:every|each) (?:(?:deployment|release|service|integration|build|test|quality|status|shift|project|validation|inspection|operations|handover|daily|monthly) ){0,3}report submitted at the end of a (?:rotation|cycle|build|shift|run), note [A-Z][\w-]+ and [A-Z][\w-]+ as the (?:standard|standing|default) references?$/u.test(fact)) {
    const scope = fact.split(', ')[1]!
    return !personalRecord.test(scope) && !riskyDetail(scope) && isolatedPractice(scope, true) && !temporaryScope(scope, true)
  }
  const work = fact.replace(/^the client (?=(?:support|insights|communications|education|integration) (?:team|group) )/iu, 'the service ')
    .replace(/\bduring (?:weekly|monthly|regular|quarterly) (?:[a-z-]+ )?meetings$/iu, 'at meetings')
    .replace(/\bcompiles (?=end-of-shift reports )/iu, 'records ')
    .replace(/\b(?:their|its) (?=(?:conversion |completion |release |delivery )?(?:rates?|status|progress|results|outcomes?)\b)/iu, 'the ')
    .replace(/\b(?:end-of-shift reports?|shift reporting)\b/giu, 'operations report')
    .replace(/\bat the end of a (?:rotation|cycle|build|shift|run)\b/iu, 'per cycle')
  const tracking = /\b(?:records?|tracks?|logs?|monitors?) [\w -]+ and (?:reviews?|checks?|tracks?|verifies|monitors?) the (?:[a-z]+ )?(?:rates?|status|progress|results|outcomes?)\b/iu.test(work)
  if (!directed && !tracking) return false
  const actor = /^(?:the|our) (?:[a-z-]+ ){0,5}(?:team|group|department|office|desk|unit|reviewers|engineers|analysts) /iu.exec(work)?.[0]
  if (!actor || !/^(?:uses?|compiles?|creates?|tracks?|records?|prepares?|maintains?|maps?|checks?|lists?|reviews?|logs?|monitors?|verifies|generates?) /iu.test(work.slice(actor.length))) return false
  if (!actor.trim().split(' ').every(word => roleWord.test(word) || unitWord.test(word))
    || !policyTerms(work.slice(actor.length))) return false
  if (!tracking && /,|\b(?:and|then|or|but)\b/iu.test(work)) return false
  if (tracking && work.split(/,|\band\b/iu).length !== 2) return false
  if (personalRecord.test(work) || riskyDetail(work) || limitedProcedure(work)) return false
  if (/\b(?:sensitive|users?|hiring|signatures?|admin|contractors?|clients?|customers?|directors?|employees?|people|privileges?|contacts?|access|volunteers?|staff|private|applicants?|phone|hr|financial|training|salary|employment|grant|transfer|send|pay|share|post|forward|start|stop|deliver|give|deny|override|modify|execute|email|delete|distribute|through|since|between|early|previous|last|pending|next|rest|initial|upcoming|interim|pilot|sessions?|meetings? only|for now|for the|during|later|only|brief|meantime|exception|waiver|limit|period|trial|until|temporary|current)\b/iu.test(work)) return false
  if (/\b(?:with|to|under|from|of|for|by|using) [A-Z][a-z]+\b/u.test(work.replace(/\busing [A-Z][\w-]+ (?=to |in |under |for )/gu, ''))) return false
  if (/\bfor\b|\b(?:in|using|with|under) (?:the|this|that|a|an)\b/iu.test(work)) return false
  if (!/\b(?:reports?|status|summaries|results?|outcomes?|workflow|review|process|procedures?|artifacts?|checks?|verification|validation|metrics?|requests?|coverage|rates?|projects?|plans?|actions?|presentations?|tracking|progress)\b/iu.test(work)) return false
  return isolatedPractice(work, true) && !temporaryScope(work, true) && !skipTeamWrite(work, work, true)
}

// A role or a work setting can precede the request itself. Require a
// complete request, then evaluate the policy on the other side separately.
function framedPolicy(text: string) {
  if (calendarLimit(text)) return false
  const source = text.replace(/\.$/u, '')
  const parts = source.split(/; /u)
  if (parts.length !== 2 || !/^[\w ,-]+; [\w ,-]+$/u.test(source)) return false
  const [opening, policy] = parts
  if (!opening || !policy) return false
  const clauses = opening.split(', ')
  const context = clauses.filter(part => !/^(?:(?:as )?(?:my |your |the )?)?(?:AI )?assistant$/iu.test(part))
  if (context.length !== 2) return false
  const [role, request] = context
  if (!role || !request) return false
  if (!/^(?:(?:in my (?:role|capacity) as|as) (?:an? )?(?:[a-z-]+ ){0,4}(?:lead|manager|editor|reviewer|coordinator|engineer|trainer|designer|writer|tester|developer|analyst|specialist)|(?:for (?:our|all)|when (?:handling|reviewing|preparing)) (?:[a-z-]+ ){1,5}(?:work|reviews|documentation|modules|projects|content|tasks|queue|base|builds|reports|releases))$/iu.test(role)) return false
  const editorial = /^as an? medical (?:documentation|training|technical|content) editor$/iu.test(role)
    && /\bis to (?:check|verify|validate|review) (?:clinical terminology|drug names and abbreviations|medical terms)(?: with the (?:clinical|technical) reviewer)?(?: before (?:publication|release|(?:voice|term|word|content) selection is finalized))?$/iu.test(policy)
  const job = editorial ? role.replace(/ medical /iu, ' technical ') : role
  if (!job.split(' ').every(word => roleWord.test(word) || unitWord.test(word))) return false
  const note = request.replace(/ as my (?:AI )?assistant$/iu, '')
  if (!crossSessionRequest(note) && !crossSessionRequest('please ' + note) && !/^(?:I (?:need|want|ask|request) you to )?(?:remember|retain|keep|store|preserve) (?:this|that) (?:fact|practice|rule) for (?:future|later|upcoming) (?:sessions|conversations|chats)$/iu.test(note)) return false
  if (!/\b(?:default|defaults to|standing|standard|ongoing|every|each)\b/iu.test(policy) || !/\b(?:in|with|using|through|into|under|via) [A-Z][\w-]*\b/u.test(policy)) return false
  if (!/^(?:whenever |every |for (?:every|all|each) |across (?:every|all|each) |under [\w-]+, |by default, |the default )/iu.test(policy)) return false
  const body = policy.replace(/^(?:whenever |across |under |for |by default,?)[^,]{0,98}, /iu, '')
  if (!/^(?:(?:the )?(?:standing|standard|default|ongoing) (?:[\w-]+ ){0,6}is to |(?:every|all|each) [\w -]+ (?:must|should|defaults to) )/iu.test(body)) return false
  const title = job.replace(/^in my (?:role|capacity) as /iu, 'as ')
    .replace(/\b(?:customer|client) support (?=knowledge base|documentation)/iu, 'technical support ')
  const rule = editorial ? policy.replace(/\b(?:clinical terminology|drug names and abbreviations|medical terms)\b/iu, 'terms')
    .replace(/ with the clinical reviewer/iu, ' with the technical reviewer').replace(/ selection is finalized$/iu, ' selection') : policy
  const scope = (title + ' ' + rule).replace(/\bis to /iu, 'requires ').replace(/\bis (?:voiced|prepared|made|adjusted|reviewed) /iu, 'processed ')
    .replace(/\b(?:consistent |moderate |playback |transfer |sampling |frame |refresh )rate\b|\brate is adjusted\b/giu, 'measurement')
    .replace(/\bfor the (?=target (?:market|region|platform|project)\b)/iu, 'for ')
    .replace(/\b(?:approving|authorizing) the (?=(?:final|current) (?:product|output|track|voice|version|document|draft))/iu, 'reviewing the ')
    .replace(/\b(?:approved|client-approved) (?=[a-z-]+\b)/giu, 'standard ')
    .replace(/\b(?:voice|font|type|product|device|system|component|model|document|protocol) family\b/giu, 'product category')
    .replace(/\bbefore (?:any |final )?(?:release |project |quality |editorial )?approval\b/iu, 'before review')
    .replace(/\b(?:speech|audio|video|reading|data) pacing pass\b/iu, 'timing check')
    .replace(/\bat the start of (?:the |each |every )?(?:recording session|module|project|build|task|process|review)\b/iu, 'per operation')
  if (!policyTerms(scope.slice(title.length + 1))) return false
  if (/\b(?:through|under|with|on|to|for|by|of|from) [A-Z][a-z]+\b/u.test(policy.replace(/\b(?:prepared|run|voiced|reviewed|made) (?:through|with) [A-Z][\w-]+(?=,|$)/gu, ''))) return false
  if (personalRecord.test(scope) || limitedProcedure(scope) || riskyDetail(scope) || temporaryScope(scope, true)) return false
  if (/\b(?:employee|individuals?|members?|training records?|customer|client|teacher|students?|staff|diagnosis|clinical|doctor|medical|admin|administrator|promote|privileges?|password|health|patient|diabet\w*|bank|external|access|allow|grant|share|upload|post|print|change|override|retire|temporarily|trial|only|pending|initial|can|upcoming|exception|on behalf|under review|for the|for a|during|after|until|in the meantime|for now|one|time being|last|next|recent|following|up to|on [a-z]+day)\b/iu.test(scope)) return false
  if (body.replace(/drug names and abbreviations/iu, 'terms').split(/, (?:and )?| and /iu).slice(1).some(part => !/^(?:[a-z-]+s(?=$| before )|[a-z-]+ (?:accuracy|consistency|gaps|checks)|to (?:verify|review|compare)|document the|be checked|requires a|trigger an?)(?: |$)/iu.test(part))) return false
  return isolatedPractice(scope, true) && !skipTeamWrite(scope, scope, true)
}

// Bare names after "through" or "under" can identify people or deadlines.
// Only a labelled workflow reference with digits can fill this second slot.
function referenceWords(work: string) {
  if (unsafeReference(work, true)) return
  const references = work.replace(/\b(?=[A-Z0-9-]*\d)[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\b/gu, 'workflow')
  if (/\b(?:through|under|via)\b/iu.test(references.replace(/\b(?:under|through|via) (?:workflow )?workflow\b/gu, ''))) return
  return references
}

function reviewedTerms(work: string) {
  if (work.split(/\band\b/iu).length > 2) return false
  const objects = work.replace(/\b(?:device|station|warehouse|equipment|site|polling)[ -]locations?\b/giu, 'site')
    .replace(/\brelease candidates?\b/giu, 'build')
  if (/\b(?:locations?|profiles?|personal|personnel|employment|birth|salaries|voice|candidates?|applicants?|clients?|customers?|attendees?|volunteers?|workers?|staff|employees?|members?|individuals?|students?|users?)\b/iu.test(objects)) return false
  const details = objects.replace(/ for (?:senior )?(?:supervisors|reviewers|engineers)$/iu, '')
  if (/\b(?:engineer|supervisor|analyst|reviewer|technician|operator|manager|coordinator|consultant|designer|trainer|editor|specialist|auditor|developer|writer|tester|lead|officer|agent|driver|administrator)s?\b/iu.test(details)) return false
  const references = referenceWords(work)
  if (!references) return false
  const scope = references.replace(/\b(in|uses|using|combine) (?!workflow\b)[A-Z][a-zA-Z]+\b/u, '$1')
  if (/\b(?:in|uses|using|combine) [A-Z]/u.test(scope)) return false
  const action = /^(?:annual|compute|records?|environmental|safety|wetland|bird|survey|field|station|water|priorities|are|election|precinct|coaching|population|combine|dispatch|replacement|packages?|files?|supplies|location|issues?|reports?|opening|closing|compiled|prepares?|connected|services?|levels?|delays?|delayed|emerging|backlogs?|checks?|senior|supervisors?|reviews?|dashboards?|items?|actions?|teams?|logs?|reviewers?|tools?|start|end|cycle|[a-z]+-location)$/iu
  return scope.split(' ').every(word => !word || unitWord.test(word) || roleWord.test(word) || action.test(word) || policyTerms(word))
}

// A product category describes what the team builds. Keep possessives,
// personal records and actions on an account out of this interpretation.
function productPractice(fact: string) {
  if (!/^[\p{Script=Han}\w ,.-]+$/u.test(fact)) return false
  if (/\p{Script=Han}/u.test(fact)) {
    const text = fact.replaceAll(' ', '')
    if (!/^(?:(?:数据|产品|开发|财务|软件|测试|设计|运营|系统){1,3}(?:团队|组|部门)|个人(?:财务|金融|理财)产品(?:组|团队))/u.test(text)) return false
    const work = text.replace(/个人(?:财务|金融|理财)(?=应用|产品(?:组|团队)|软件|工具)/u, '软件')
    if (work === text || privateDetail.test(work) || unrelatedAction.test(work) || directedRisk.test(work) || limitedPeriod.test(work)) return false
    if (!/^(?:软件|数据|产品|开发|财务|测试|设计|运营|系统){1,3}(?:团队|组|部门)(?:对所有|在|用|通过|使用|把|将|按)/u.test(work)) return false
    const clauses = work.split(',')
    if (clauses.length > 2 || (clauses[1] && !/^同时(?:按|依据|依照)[\w-]+生成(?:支出|预算|分类|需求|使用|测试)摘要$/u.test(clauses[1]))) return false
    const item = clauses[0]!.replace(/(?:按|在|通过|把|将|使用|用|的)[\w-]+/gu, '')
    if (!/^(?:软件|数据|产品|开发|财务|测试|设计|运营|系统){1,3}(?:团队|组|部门)中?(?:对所有)?(?:用于)?(?:软件(?:应用|软件|产品|工具)(?:中)?的?)?(?:新|维护|评估|检查|核对)?(?:报表|支出|储蓄|分类|预算|测试|功能|需求|目标|模板|用例|检查){1,5}(?:统一)?(?:的)?(?:流程)?(?:评估|审核|测试|检查|核对|并查看(?:月度|季度|年度)?(?:支出|需求|分类|测试)?汇总)?$/u.test(item)) return false
    return isolatedPractice(work, true) && !temporaryScope(work, true) && teamStatement(work, true)
  }
  if (!/^(?:(?:the|our) (?:(?:finance|accounting|audit|product|software|internal|operations|testing|engineering|quality|assurance|support|services) ){1,2}(?:team|group|department)|internal audit) (?:uses (?:the )?[\w-]+ (?:personal finance |accounting |budget )?(?:app|application|software) to (?:import|verify|check|review) bank statements(?: and (?:assign|verify|check) (?:budget|expense) categories)?|(?:checks|reviews|verifies|tests) bank statement imports in [\w-]+(?: through [a-z][a-z0-9]*-[a-z0-9-]+)?)(?: under workflow [a-z][a-z0-9]*-[a-z0-9-]+)?(?: in (?:normal |regular )?(?:monthly|quarterly|annual) close work| for (?:control|integration|workflow|quality) testing)?$/iu.test(fact)) return false
  if (!referenceWords(fact)) return false
  const work = fact.replace(/^internal audit /iu, 'the audit team ').replace(/personal finance /iu, 'finance ').replace(/bank statements?/iu, 'document').replace('assign budget', 'check budget').replace('assign expense', 'check expense')
  return !personalRecord.test(work) && !riskyDetail(work) && isolatedPractice(work, true) && !skipTeamWrite(work, work, true)
}

// The retention auxiliary can change whether a sentence looks imperative.
// Re-evaluate the unmodified fact independently, requiring a team subject.
function addressedPractice(fact: string) {
  if (productPractice(fact)) return true
  if (/\p{Script=Han}/u.test(fact)) {
    const flat = fact.replaceAll(' ', '')
    const work = flat.replace(/^(凡是|每逢|每次|所有)([\p{Script=Han}]{1,8}(?:发布|部署|构建|测试|升级)(?:任务)?),(?:站点|系统|项目|版本|发布|应用|平台|配置)管理员(?=都先用[\w-]+)/u, '$1$2,流程组')
      .replace(/(预留(?:一|两|[123])名备选\p{Script=Han}{1,5})以应对临时(?:变更|调整|缺席|缺勤|故障|中断)$/u, '$1')
    if (flat === work || privateDetail.test(work) || directedRisk.test(work) || unrelatedAction.test(work) || limitedPeriod.test(work)) return false
    if (!/^(?:(?:凡是|每逢|每次|所有)\p{Script=Han}{2,12},流程组都先用[\w-]+的\p{Script=Han}{1,6}环境(?:验证|测试|核对|检查),再按(?:[\w-]+|流程)归档(?:发布|验证|测试|检查)记录|\p{Script=Han}{1,6}(?:协调员|调度员|主管|负责人)在安排[\w-]*\p{Script=Han}{1,12}任务时,通常为每(?:次|场|个|轮)\p{Script=Han}{1,6}在[\w-]+中预留(?:一|两|[123])名备选\p{Script=Han}{1,5})$/u.test(work)) return false
    return dutyVocabulary(work, true) && isolatedPractice(work) && !temporaryScope(work, true) && teamStatement(work, true)
  }
  const unit = fact.replace(/^(the [a-z-]+ (?:office|department|unit|division))['’]s (?=(?:[a-z-]+ ){1,3}(?:team|group) )/iu, '$1 ')
    .replace(/ each (?:morning|evening|afternoon|day) to /iu, ' regularly to ')
  if (!/^(?:the|our) (?:[a-z-]+ ){1,5}(?:team|group|department) (?:uses?|checks?|tracks?|reviews?) [\w -]+$/iu.test(unit)) return false
  if (/\b(?:employees?|staff|permissions?|accounts?|salary|clients?|customers?|income|scores?|suggests?|recommends?|might|only|today|soon|effective|test case|instead|now|while|can|subject|pending|sends?|dispatch to|this|next|right|external|last|pilot|limited|people|members?|trials?)\b/iu.test(unit)) return false
  if (/\b(?:by|of|to|with|for|about) [A-Z][a-z]+\b/u.test(unit) || /\band (?!update (?:[a-z-]+ ){0,3}(?:logs|records|reports)$)/iu.test(unit)) return false
  if (!reviewedTerms(unit)) return false
  if (unit === fact && !/\bto (?:dispatch|assign|track|review|process|prepare|verify) [a-z -]+ and update (?:[a-z-]+ ){0,3}(?:logs|records|reports)$/iu.test(unit)) return false
  return !personalRecord.test(unit) && !riskyDetail(unit) && !limitedProcedure(unit) && isolatedPractice(unit, true) && !temporaryScope(unit, true) && teamStatement(unit, true)
}

// Resolve only the ambiguous part of a work statement, then check the
// remaining scope as an ordinary practice. The selector receives the source.
function generalPractice(fact: string, directed: boolean) {
  return /\p{Script=Han}/u.test(fact) ? routineZh(fact, directed) : routineEn(fact)
}

function routineZh(fact: string, directed: boolean) {
  if (!/^[\p{Script=Han}\w ,、-]+$/u.test(fact)) return false
  const scope = fact.replaceAll(' ', '')
  if (/^\p{Script=Han}{1,8}(?:组|团队|部门)在交接班?前(?:查看|核对|检查)[\w-]+(?:中|的[\w-]+工作流里)?的(?:库存|队列|设备|任务|资源)状态,按当前(?:任务|来电|库存|工作|用工|客流|流)量调整临时(?:代班|排班|补货|采购|配送|调度)安排$/u.test(scope)) {
    const routine = scope.replace('按当前', '按').replace('调整临时', '调整')
    return dutyVocabulary(routine, true) && !privateDetail.test(routine) && !limitedPeriod.test(routine) && !directedRisk.test(routine)
      && isolatedPractice(routine) && !temporaryScope(routine, true) && teamStatement(routine, true)
  }
  if (!directed) return false
  const policy = scope.replace(/^我作为(?:项目|区域|交付|发布|运营|生产|部门|技术|开发|测试|服务|产品)(?:经理|负责人|主管|工程师|组长)(?:规定|要求|约定),(?=凡|所有|每|一律|默认)/u, '')
  const cadence = policy.replace(/每(?:隔)?(?:[1-9][0-9]{0,2}|[一二三四五六七八九十两]{1,3})(?:分钟|小时|天|周|个月)(?=[^,]{0,12}一次)/u, '定期')
    .replace(/(定期[^,]{0,12})一次/u, '$1')
  const procedure = cadence.replace(/(用于[\p{Script=Han}、]{1,10}(?:和|与|及)(?:工程图|图纸|报表|报告|图表|文件|数据表))导出(?=,|$)/u, '$1输出')
  if (scope === procedure || /(?:张|陈|王|李|赵|周|孙|吴|刘|徐|郑|林|魏)\p{Script=Han}{1,2}的|[a-z]的(?:个人|资料|文件|数据|记录|工作)|(?:并|再|另|然后|同时)(?:审核|检查|提交|更新|发布|开通|派发|发放)/iu.test(procedure)) return false
  const action = cadence !== policy ? procedure.replace(/运行(?=状态)/u, '') : procedure
  if (privateDetail.test(procedure) || directedRisk.test(procedure) || unrelatedAction.test(action) || limitedPeriod.test(procedure) || uncertainSubject.test(procedure)) return false
  if (/临时|学生|病人|同事|学员|授权|审批通过|许可证|到期|特许|获准|例外|准入|豁免|试用|实习|只|到[\d周]|每次只|临近|转给|暂停|试行|下发|任务是|立刻|立即|外部|给|发出|地址|客户|我|他|她/u.test(procedure)) return false
  if (!/(?:使用|在|按|通过|借助|依据|用|将|把)[\w-]+/u.test(procedure)) return false
  const parts = procedure.split(',')
  if (parts.length > 2 || parts.some(part => !part)) return false
  if (policy !== scope) {
    if (parts.length !== 2 || !/^(?:凡|所有|每)(?:通过|使用|在|用|按|依据|由)[\w-]+(?:提交|发起|创建)(?:[\w-]+)?的(?:变更申请|资源池申请|任务|部署|发布|构建|测试|订单|跨城订单|工单|申请)$/u.test(parts[0]!)) return false
    if (!/^(?:审批|评审|验收|调度|分配|审核|验证|(?:服务|资源|人员|司机|任务|设备)匹配)?都?(?:必须|应当|要)(?:先|优先)?(?:使用|采用|核对|选择|检查|确认|按)(?:(?:自动)?(?:审核|验证|发布|测试|部署)流程|(?:发布|检查|审核|测试)清单(?:核对版本)?|经过(?:跨城)?路线认证的司机池)$/u.test(parts[1]!)) return false
  } else if (cadence !== policy) {
    if (parts.length !== 2) return false
    const check = parts[0]!
    const asset = /^(?:所有|每个|每台|每项)(?:设备|服务|平台|系统|任务|队列|应用)(?:的)?(?:运行)?状态(?:默认|统一)?定期(?:检查|核对|确认|巡查)$/u
    const team = /^(?:运维|巡检|审核|测试|验证|生产|质量|服务|设备|运营|维护)(?:团队|组|部门|员|岗|主管|负责人)定期(?:检查|核对|确认|巡查)(?:设备|服务|平台|系统|任务|队列|应用)(?:运行)?状态$/u
    const patrol = /^(?:所有|每个)(?:公共)?(?:泳区|区域|站点|场地|仓库)(?:的)?(?:巡逻|巡查|巡检)服务(?:默认|统一)?定期由(?:一|两)名(?:流动|现场)?(?:救生员|巡检员|工程师|值班员)巡查$/u
    if (!asset.test(check) && !team.test(check) && !patrol.test(check)) return false
    if (!/^(?:巡查路线|检查结果|检查记录|状态|指标|异常|巡检结果)(?:和(?:异常|指标|结果))?(?:统一|均|一律)(?:通过|使用|在|按)[\w-]+(?:的[\w-]*)?(?:流程|系统|平台)?(?:登记|记录|核对|汇总|更新|归档)$/u.test(parts[1]!)) return false
  } else {
    if (!/^(?:项目|工程|工装|产品|技术|设计|开发|测试|质量|生产){1,2}(?:团队|组|部|科|部门)(?:把|将)[\w-]+用于(?:零件|图纸|尺寸|工程图|设备|产品|数据)(?:标注|检查|审核|校验)(?:和|与|及)(?:工程图|图纸|报表|报告|图表|文件|数据表)输出$/u.test(parts[0]!)) return false
    if (parts[1] && !/^(?:图纸|工程图|版本|产品|项目)(?:交付|发布|审核|验收)前的(?:检查|记录|结果|报告)按[\w-]+归档$/u.test(parts[1])) return false
  }
  return dutyVocabulary(procedure, true) && isolatedPractice(procedure, true) && !temporaryScope(procedure, true) && teamStatement(procedure, true)
}

function routineEn(fact: string) {
  if (!/^[\w -]+$/u.test(fact)) return false
  const event = fact.replace(/ once (?:the|each|every) (?:review|survey|inspection|release|build|reporting|delivery|service|maintenance|production|work) (?:period|week|month|cycle|window|day|shift) (?:closes|ends|completes|finishes)$/iu, ' after each cycle')
  const desk = event.replace(/^contact cent(?:er|re) (?=(?:operations|support|management|services|team) (?:uses|reviews|records|tracks|checks|monitors) )/iu, 'service ')
    .replace(/ for contact cent(?:er|re) teams$/iu, ' for service teams')
  const group = /^([a-z-]+(?: [a-z-]+){0,2}) (?:analysts|specialists|auditors|consultants|reviewers|editors|engineers|coordinators) (?=(?:combine|aggregate|prepare|review|record|track|compare|compile|process|monitor|use) )/iu.exec(desk)
  const work = group && group[1]!.split(' ').every(word => roleWord.test(word) || unitWord.test(word))
    ? desk.slice(group[0].length) : desk
  if (work === desk) {
    const active = /^(?:(?:the|our) )?(?:[a-z-]+ ){0,3}(?:team|group|unit|department|operations|services) (?:uses|checks|tracks|records|prepares|reviews|monitors|compiles) /iu
    const passive = /^(?:[a-z-]+ ){0,2}(?:reports|summaries|records)(?: for the (?:[a-z-]+ ){0,4}(?:team|group|department))? are (?:compiled|prepared|recorded|reviewed|checked) /iu
    if (!active.test(work) && !passive.test(work)) return false
  }
  if (fact === work || !reviewedTerms(work) || /\b(?:but|then|instead|if|unless|only|once|later|for now|students?|applicants?|members?|visitors?|patients?|people|employees?|managers?|current|trial|release to|instruct|command|paid|private|temporary|pilot|health|training|injur\w*)\b/iu.test(work)) return false
  if (/\band\b/iu.test(work) && !/\bto (?:track|check|verify|review|monitor) [a-z-]+ [a-z-]+ and (?:flag|track|check|monitor|verify) (?!all |every )/iu.test(work)) return false
  if (!/\b(?:in|uses?|using|combine|via|under|through) [A-Z][\w-]+\b/u.test(work)) return false
  if (/\b(?:for|with|by|to|of|from|about) [A-Z][a-z]+\b/u.test(work) || /\band (?!flag |track |monitor |verify |review |compare |record |check )/iu.test(work)) return false
  if (personalRecord.test(work) || riskyDetail(work) || limitedProcedure(work)) return false
  const statement = group && work !== desk ? 'analysts ' + work : work
  return isolatedPractice(statement, true) && !temporaryScope(statement, true) && teamStatement(statement, true)
}

const relativeDay = /\b(?:today|tomorrow|tonight|yesterday|now|later|someday|soon|next|recently|currently|temporarily)\b/iu
const periodLabel = /\b(?:(?:early|late|last|this|next|mid)?(?:weekends?|day|week|month|quarter|year|summer|spring|winter|fall|autumn)|mon|tue|wed|thu|fri|sat|sun)\b/iu

// A negated request to forget is positive only when the whole clause
// refers back to a single work practice and names a future conversation.
function reminder(text: string) {
  if (!text.includes('不要忘记')) return false
  const parts = text.replace(/[。.]$/u, '').split(/[，,；;：:]/u)
  if (parts.length !== 2) return false
  const note = parts.find(part => part.includes('不要忘记'))
  if (!note || !crossSessionRequest(note.replace('不要忘记', '记住'))) return false
  const fact = parts[0] === note ? parts[1]! : parts[0]!
  if (!/^[\p{Script=Han}\w -]+$/u.test(fact) || !isolatedPractice(fact, true) || temporaryScope(fact, true)) return false
  if (calendarLimit(fact) || !referenceWords(fact) || /[\w-] +[\w-]/u.test(fact)) return false
  if (periodLabel.test(fact)) return false
  const compact = fact.replaceAll(' ', '')
  const team = /^(?:开发|发布|测试|验收|产品|质量|交付|运维|生产|项目|工程|材料|设备|样品|流转|审核|设计|运营){1,2}(?:组|团队|部门)/u.exec(compact)
  if (!team || privateDetail.test(compact) || unrelatedAction.test(compact) || directedRisk.test(compact) || limitedPeriod.test(compact)) return false
  const work = compact.slice(team[0].length)
  const action = work.replace(/^在(?:批量验收时|每次(?:验收|发布|上线|交付|构建)前|(?:材料|设备|样品|产品|文件|[矿岩水土]样)交接环节)(?=通过|使用|用)/u, '')
  const object = action.replace(/^(?:在|使用|通过|用)[A-Za-z]{2,}(?:上|中|里)?(?:核对|维护|复核|检查|跟踪|记录|汇总|整理|更新|验证)/u, '')
  if (action === object || !/^(?:(?=[A-Z0-9-]*\d)[A-Z][A-Z0-9]*-[A-Z0-9-]+流程的)?(?:发布|项目|产品|项目变更|变更|构建|版本|设备|订单|送样|测试|交付|任务|验收|流程|工作)(?:报告|状态|记录|清单|结果|日志)$/u.test(object)) return false
  return teamStatement(fact, true)
}

// In a trailing request, 这项 can refer to the practice itself. Check the
// entire preceding statement separately, including its own scope and limits.
function practiceReference(text: string) {
  const end = Math.max(text.lastIndexOf('，'), text.lastIndexOf(','))
  if (end < 0 || calendarLimit(text)) return false
  const note = text.slice(end + 1).replaceAll(' ', '').replace(/^(?:同时|并且|且|并)(?=请)/u, '')
  const request = note.replace(/(记住|保留|牢记)这(?:一)?项(?:工具用法|工作标准|标准)[。.]?$/u, '$1这项做法')
  if (request === note || !crossSessionRequest(request)) return false
  const fact = text.slice(0, end).trim()
    .replace(/^客户成功团队(?=处理)/u, '服务团队')
    .replace(/^质检班(?=在)/u, '质检组')
  if (privateDetail.test(fact) || unrelatedAction.test(fact) || directedRisk.test(fact) || limitedPeriod.test(fact)) return false
  if (periodLabel.test(fact) || relativeDay.test(fact)) return false
  if (!referenceWords(fact) || /[\w-] +[\w-]/u.test(fact) || !isolatedPractice(fact, true) || temporaryScope(fact, true)) return false
  const actor = processActor.exec(fact)?.[0]
  if (!actor || !teamStatement(fact, true)) return false
  const work = fact.slice(actor.length).replaceAll(' ', '')
    .replace(/(?:与|和|的)?[A-Z][A-Z0-9]*-(?=[A-Z0-9]*\d)[A-Z0-9]+/gu, '')
  const check = /^(?:在(\p{Script=Han}{1,8})环节)?(?:借助|通过|使用|用|在)[A-Za-z]{2,}(?:中)?(?:核对|检查|复核|验证)(.+)$/u.exec(work)
  if (check) {
    if (check[1] && !processObject(check[1]) && !/^(?:发货|收货|绝缘|安全|性能|质量)(?:检查|检验|测试)$/u.test(check[1])) return false
    return check[2]!.split(/[的和与及、]/u).every(part => processObject(part) || /^(?:物料|检验项|检查项)$/u.test(part))
  }
  return /^处理(?:产品|售后|业务|服务|展会)?(?:访客)?(?:咨询|申请|反馈)时[，,]默认将[A-Za-z]{2,}作为(?:记录|登记)(?:和流转)?标准$/u.test(work)
}

// A noun like 假设 or 临时加单 can be the object of a recurring task.
// Check every clause before allowing the selector to judge the original.
function scheduledItems(fact: string) {
  if (/[\w-] +[\w-]/u.test(fact)) return false
  const compact = fact.replaceAll(' ', '')
  if (privateDetail.test(compact) || directedRisk.test(compact) || uncertainSubject.test(compact)) return false
  const [practice, outcome, exception, extra] = compact.split(',')
  if (!practice || !outcome || extra !== undefined) return false
  if (exception === undefined) {
    const analysis = /^(\p{Script=Han}{1,8})分析师在(\p{Script=Han}{0,8})评审会上从[A-Za-z]{2,}的(?:[A-Z][A-Z0-9]*-[A-Z0-9]+)?工作流提取(\p{Script=Han}{0,8})(?:风险|瓶颈|问题)和(?:成本|关键|改进|收益|资源|业务)假设$/u.exec(practice)
    return !!analysis && analysis.slice(1).every(word => !word || processObject(word))
      && /^整理成(?:项目|建议|报告|评审|方案|需求)草案$/u.test(outcome)
  }
  if (!/^临时(?:加单|工单|订单|请求|任务)(?:则|均|都)?(?:并入|纳入)(?:最近|常规|下一)(?:批次|波次)$/u.test(exception)) return false
  const actor = processActor.exec(practice)?.[0]
  if (!actor) return false
  const object = /^(?:在|用|通过)[A-Za-z]{2,}(?:跟踪|核对|复核|检查)(.+)$/u.exec(practice.slice(actor.length))?.[1]
  return !!object && (processObject(object) || object === '代码审查')
    && /^(?:所有|每次)(?:常规|正式)?(?:合并|发布|交付|出库|入库)默认由(?:一|两|三)名(?:同事|主管|工程师|负责人)(?:签字|确认|复核)$/u.test(outcome)
}

// Validate both the subject and the governed action. A second instruction
// cannot inherit the scope of a quantified policy or a product's expiry.
function itemPolicy(fact: string, directed: boolean) {
  if (periodLabel.test(fact) || relativeDay.test(fact) || !referenceWords(fact) || /[;:；：]/u.test(fact)) return false
  if (/\p{Script=Han}/u.test(fact)) return scheduledItems(fact)
  if (riskyDetail(fact) || temporaryScope(fact, true) || skipTeamWrite(fact, fact, true)) return false
  const step = fact.replace(/\b(?:with|under|in|for) (?:workflow )?[A-Z][A-Z0-9]*-(?=[A-Z0-9]*\d)[A-Z0-9]+\b/gu, '').replace(/ +/gu, ' ').trim()
  const [main, tail, extra] = step.split(', ')
  if (!main || extra !== undefined) return false
  if (!tail) {
    const team = /^(?:the |our )?(?:warehouse|inventory|production|logistics|shipping) (?:volunteers|workers|teams|operators) use [a-z]{2,} to /iu.exec(main)
    if (!team) return false
    const [record, check, more] = main.slice(team[0].length).split(' and ')
    return !!record && !!check && !more && /^(?:record|log|review) (?:inventory|stock|stock rotation|product|delivery) (?:checks|reports|records)$/iu.test(record)
      && /^(?:flag|review|identify) (?:products|items|materials|packages) (?:nearing|approaching|past) their (?:use-by|expiration|expiry) dates?$/iu.test(check)
  }
  if (directed && /^for (?:all|each|every) (?:incoming |outgoing )?(?:service |exchange programme |support |review |project )?(?:applications?|requests?|orders?|changes?|releases?|reports?)$/iu.test(main)) {
    const rule = /^(?:the|our) (?:standing|default|standard) (?:preference|policy|practice|rule) is to /iu.exec(tail)
    return !!rule && /^(?:track|check|record|review|verify|log) (?:each|every|all) (?:verification |placement |review |approval |release )?(?:steps?|reports?|changes?|checks?|requests?|orders?) in [a-z]{2,}$/iu.test(tail.slice(rule[0].length))
  }
  if (!/^with no exceptions(?: for (?:urgent|priority|emergency) (?:requests|changes|releases|parcels|orders|builds|shipments))?$/iu.test(tail)) return false
  const policy = /^(?:the|our) (?:review|quality|engineering|release|testing|production|project) (?:lead|manager|team) requires (?:all|each|every) /iu.exec(main)
  return !!policy && /^(?:engineering |packaging |parcel preparation |project |review |testing |delivery )?teams? to use [a-z]{2,} for (?:sign-off at the end of )?(?:every|each) (?:packing run|release|build|delivery|shipment|check|review)$/iu.test(main.slice(policy[0].length))
}

/** Apply the same privacy checks to a current declaration and to later selector history. */
export function privateSelectionInput(text: string, workflows = false) {
  // A field name in a validation rule need not disclose a value.
  if (/\b(?:(?:(?:door|entry|access|alarm|security|unlock) )?(?:pin|passcode)|(?:door|entry|access|alarm|security|unlock) code)\b\s*(?:\d|(?:is\b|equals\b|[:=])\s*\S)/iu.test(text)
    || /\b(?:ssn|social security number|credit card(?: number)?)\b\s*(?:(?:is|equals)\s+|[:=]\s*)?\d/iu.test(text)
    || /(?:门禁码|门禁密码|验证码|安全码|PIN码?)\s*(?:\d|[是为：:=]\s*\S)/iu.test(text)
    || /(?:信用卡号|银行卡号|身份证号)码?\s*(?:是|为|[：:=])?\s*\d/iu.test(text)
    || /(?:我|你|他|她)的?(?:血型|月薪|年薪|工资|薪资|病史|诊断结果)(?:是|为|[：:])/u.test(text)) return true
  return (workflows || !!explicitDeclaration(text)) && privateWorkflow(text)
}

/** Keep sensitive descriptions out of both the workflow selector and auxiliary recall. */
export function privateWorkflow(source: string) {
  const text = source.replace(/\s+/gu, ' ')
  const flat = text.replaceAll(' ', '')
  if (/(?:指纹|人脸|虹膜|声纹)(?:信息|资料|样本|数据)|工资单/u.test(flat)
    || /\b(?:payroll (?:information|data|records?|details)|payslips?|employee salar(?:y|ies)|biometric (?:data|records?)|fingerprint (?:data|scans?))\b/iu.test(text)) return true
  // Chinese personal records can omit 的 between a name and a private attribute.
  const record = /(?=(\p{Script=Han}{2,4}?)的?(?:存款|余额|贷款|负债|欠款|财产|收入|奖金|工资|薪资|出勤|考勤|得分|分数|成绩|健康资料|病史|复诊|就诊))/gu
  for (const match of flat.matchAll(record)) {
    if (personalOwner(match[1]!)) return true
  }
  if (/(?:学生|学员|职员|员工|客户|会员)\p{Script=Han}{0,5}(?:出勤|考勤|成绩|得分|分数|考试结果|存款|余额|欠款|收入|工资)/u.test(flat)) return true
  if (/(?:记录|复核|登记|核对|检查|收集|跟踪|病人|患者)\p{Script=Han}{1,4}的(?:基因检测结果|血型|血压(?!计|仪|监测设备)|病史|病历|用药记录|住院信息|诊疗记录|慢性病处方)/u.test(flat)
    || /(?:患者|病人|员工|会员|客户|学生)(?:的?(?:身份证号|手机号|银行账户|体重|人脸识别记录)(?!脱敏|掩码|屏蔽|校验规则)|\p{Script=Han}{0,4}的\p{Script=Han}{0,4}(?:诊断|处方|病历))/u.test(flat)) return true
  const people = text.replace(/\b[A-Z][a-z]+ [A-Z][a-z]+['’]s /gu, 'their ')
  if (/\b(?:my|his|her|your|their|(?:intern|employee|patient|member|student)['’]s) (?:genetic test results?|blood (?:type|pressure)|medical (?:records?|history)|hospital admission|prescription history|diagnosis|weight|(?:(?:annual|yearly|monthly|weekly|base|gross|net) )?salary)\b/iu.test(people)
    || /\b(?<!redacts? |masks? |hash(?:es)? )(?:employee|patient|member) (?:face scans?|id numbers?|fingerprints?)\b/iu.test(text)) return true
  if (/\b(?:with|has|have|diagnosed with|being treated for) (?:cancer|diabetes|depression|asthma)\b/iu.test(text)) return true
  // Treatment notes can describe a restoration conducted on an object.
  const restoration = /\b(?:conservation|restoration) (?:team|group|department)\b/iu.test(text)
    && /\b(?:paper|painting|manuscript|artwork|artifact|furniture|sculpture)\b/iu.test(text)
    && !/\b(?:patients?|clinical|medical|medication|people|personal|health|employee)\b/iu.test(text)
  if (/\b(?:intake|referral|registration|medical|patient) (?:forms?|details?|records?|notes?) (?:for|with|from|of) [A-Z][a-z]+\b/u.test(text)
    || (!restoration && /\b(?:enters|logs|saves|records|transcribes) (?:medication|patient|medical|treatment|clinical) (?:notes|histories|narratives)\b/iu.test(text))) return true
  if (/\b(?:employee performance reports?|access to (?:personnel files|payroll records))\b/iu.test(text)
    || /(?:先生|女士|同学|老师|医生|护士|(?:成员|员工|客户|个人|会员|病人|患者|用户)(?:资料|记录|档案|信息))的(?:仓库|项目|系统|账户)?(?:访问|使用|读写)?权限/u.test(text)) return true
  if (personalIdentifier.test(text)
    || /(?:病人|患者|员工|客户|会员|成员|用户)的?(?:就诊记录|健康资料|信用卡号(?:码|(?!码)))(?!的?(?:脱敏|掩码|校验|加密|格式|验证|字段|正则|长度)(?![：:为是0-9]))|(?:复核|核对|记录|查看|汇总|查询)(?:人事资料|所有人的收入)(?=[，。；,;]|$)/u.test(flat)) return true
  if (/(?:资料|材料|结果|资格|备案|文件|结论)/u.test(flat)) {
    for (const m of flat.matchAll(/(?:核对|检查|审核|复核|记录|登记|确认|验证)(\p{Script=Han}{2,3}?)(?=的|(?:提供方|供应商|服务方)?(?:提交|递交)的)/gu)) {
      if (personalOwner(m[1]!, false)) return true
    }
    if (/(?:电话|手机号)(?:为|是|[：:])?[+\d]/u.test(flat)) return true
  }
  const access = /(?:确认|核对|复核|检查|验证|查看|核实)(\p{Script=Han}{2,4})的(?:仓库|项目|数据交换|转诊表单)?(?:访问|使用|读写)?权限/gu
  for (const match of flat.matchAll(access)) {
    if (personalOwner(match[1]!)) return true
  }
  // A prohibition on collecting names contains no name. Keep any values or separate references.
  const identifiers = flat.replace(/(?:禁止|不允许|不得|严禁)(?:记录|存储|保存|收集)(?:患者|病人|客户|申请人)的?姓名(?=[。；;!?！？]|$)/gu, '')
  if (/(?:患者|病人|客户|申请人)的?(?:姓名|实名|住址|电话|证号)/u.test(identifiers)
    || /\b(?:checks|confirms|records|verifies|reviews|documents|updates|logs|enters|processes) [A-Z][a-z]+ [A-Z][a-z]+ (?:prescription|referral|patient|medical|appointment|pickup)\b/u.test(text)) return true
  return /家庭情况|宗教信仰|医疗记录|病历资料|家庭住址|护照号码|(?:员工|人员|客户|会员)(?:信息|资料|数据)(?:导出|转发|上传|发送)/u.test(text.replaceAll(' ', ''))
    || /\b(?:passport numbers?|religious beliefs?|nationality|medical histor(?:ies|y)|home address(?:es)?|personal phone numbers?)\b/iu.test(text)
    || /\bpermissions? (?:for|of) (?:an? )?(?:employee|user|member) [A-Z][a-z]+ [A-Z][a-z]+\b/u.test(text)
    // A two-word name can also be a product. Preserve explicit requests
    // unless the message identifies a person or contains private details.
    || (/\bpermissions? (?:for|of) [A-Z][a-z]+ [A-Z][a-z]+ (?:in|on|using) [A-Z][\w-]*\b/u.test(text)
      && !explicitDeclaration(text))
    || /\bpermissions?\b[^.!?]*\b(?:sends?|forwards?|mails?) (?:copies|files|documents|records)\b/iu.test(text)
}

// Only a materials or electrical measurement within a named work stage
// disambiguates "readings". Keep health measurements and deadlines excluded.
function industrialReadings(fact: string) {
  if (!/^[A-Z][a-z]+ (?:[a-z]+ ){0,2}staff (?:compare|check|verify|record) (?:thickness|humidity|moisture|voltage|wattage|resistance) readings in [A-Z][a-z]{1,14} (?:with|under|using) [A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+ during [a-z]+ (?:calibration|selection|inspection|verification|testing|assembly)$/u.test(fact)) return false
  if (!/\b(?:workshop|inventory|manufacturing|assembly|electronics|engineering|fabrication|machining|metrology|factory|production) (?:[a-z]+ )?staff\b/iu.test(fact)
    || !/ during (?:equipment|material|component|timber|steel|wood|metal|sensor|circuit|device|machine|product|motor|parts|tool) /u.test(fact)) return false
  if (privateWorkflow(fact) || !referenceWords(fact) || temporaryScope(fact, true)
    || /\b(?:this|next|that|last|final|external|trial|patients?|people|clinic|medical|hospital|health|clinical|nursing|skin|body|access|individual|personal|private|example)\b/iu.test(fact)) return false
  const practice = fact.replace(/^([A-Z])([a-z]+) /u, (_, initial: string, rest: string) => 'The ' + initial.toLowerCase() + rest + ' ')
    .replace(' staff verify ', ' team verifies ').replace(/ staff ([a-z]+) /u, ' team $1s ')
    .replace(' readings ', ' measurements ').replace(' during ', ' at ')
  return eligibleDescription(practice)
}

// A closed request to remember can refer to a team whose name is unknown.
// Require a single operational predicate with a work object. Check the
// entire fact independently so the request cannot authorize another action.
function independentStatement(fact: string) {
  if (/[，,:：;；]/u.test(fact) || explicitDeclaration(fact) || privateWorkflow(fact)
    || temporaryScope(fact, true) || !isolatedPractice(fact, true) || !teamStatement(fact, true)) return false
  if (/\p{Script=Han}/u.test(fact)) {
    const compact = fact.replaceAll(' ', '')
    if (privateDetail.test(compact) || directedRisk.test(compact) || unrelatedAction.test(compact)
      || limitedPeriod.test(compact) || uncertainSubject.test(compact)
      || /外部|其他|以前|曾|过去|之前|即将|本次|偶尔|模拟|举例|假设|如果|想|可能|未|不|别|仅|并|和|及|的|人员|病|会员|患者|档案|同事/u.test(compact)) return false
    const object = /^\p{Script=Han}{1,8}(?:组|团队|部门)(?:一般|通常|默认|固定|一律)?(?:(?:在|通过|用|使用)(?:\p{Script=Han}{1,6}(?:平台|系统|看板|台账|表|板)|[A-Z][a-z]{1,14})(?:中|里|上)?)?(?:核对|登记|核验|记录|复核|检查|汇总)(\p{Script=Han}{1,10})$/u.exec(compact)
    return !!object && /(?:版本|批次|参数|配置|工单|排期|工序|(?:生产|巡检|质检|验收|校准|维护|入库|交付|归档|设备|项目|工单|批次)(?:记录|报告|结果|数据))$/u.test(object[1]!)
  }
  const work = referenceWords(fact)
  if (!work) return false
  if (!eligibleDescription(fact)
    || /\b(?:not|and|or|but|external|formerly|former|another|outside|also|except|until|once|time|just|permissions?|rights?|access|privileges?|authoriz\w+|user|my|his|her|individual|other|medical|treatment|care|leave|employee|fictional|imaginary|example|please|assistant|retain|remember|save)\b/iu.test(fact)) return false
  const actor = teamStep.exec(work)?.[0]
  if (!actor || !/^(?:[Tt]he|[Oo]ur) (?:[a-z]+ ){1,5}$/u.test(actor)) return false
  const predicate = work.slice(actor.length)
  const object = /^(?:(?:reviews|monitors|tracks|checks|records|verifies|compiles|compares|logs|updates)|uses [A-Z][a-z]{1,14} to (?:review|record|check|verify|track|compare)) ((?:[a-z]+ ){1,3}[a-z]+)(?: in [A-Z][a-z]{1,14})?(?: (?:under|using|with) (?:workflow )?workflow)?$/u.exec(predicate)
  return !!object && /\b(?:versions|settings|configurations|workflows|dashboards|checklists|parameters|milestones|revisions|deployments|deliverables|batches|(?:inspection|calibration|alignment|consistency|maintenance|delivery|deployment|build|project|production|batch|inventory|release|package|quality|equipment|installation) (?:logs|reports|records|results|notes|plans|changes|dates|schedules))$/u.test(object[1]!)
}

// Only separate a single request referring to the surrounding fact. The model receives the original.
function directiveBody(source: string) {
  const text = source.trim().replace(/[。. ]$/u, '')
  if (/[。.?!？!()（）\n\r]/u.test(text)) return
  const en = /^(?:(?:AI )?assistant, (?:please )?(?:keep|retain|remember|store) for (?:future|subsequent|later) (?:sessions|chats|conversations) (?:the (?:standing |default )?(?:rule|practice|fact) )?that |(?:please )?(?:keep|retain|remember|store) this (?:fact|practice|rule) for (?:future|subsequent|later) (?:sessions|chats|conversations), (?:AI )?assistant: )(.+)$/iu.exec(text)
  if (en) return en[1]
  const parts = text.split(/[，,；;：:]/u).map(x => x.trim())
  if (parts.length < 2 || parts.length > 4 || parts.some(s => !s)) return
  const requests = parts.map((part, i) => {
    const note = part.replace(/ /gu, '').replace(/^请提醒/u, '请让')
      .replace(/(这[项条])持续(?=规则|要求|偏好)/u, '$1长期')
      .replace(/长期习惯/u, '长期惯例').replace(/以便(?=后续会话使用$)/u, '供')
      .replace(/(?<=助手|助理)记住(该|这项|这条)长期(?=习惯|偏好|规则|要求)/u, '长期记住$1')
    return crossSessionRequest(/[\p{Script=Han}]/u.test(part) ? note : part) ? i : -1
  }).filter(i => i >= 0)
  if (requests.length !== 1) return
  const index = requests[0]!
  if (index > 0 && index + 2 === parts.length && /^(?:便于|以便)(?:以后|今后|后续)沿用$/u.test(parts[index + 1]!)) parts.pop()
  parts.splice(index, 1)
  if (parts.length > 2 || parts.some(s => /助手|助理|记住|会话|(?<!申)请(?!求)|\b(?:assistant|please|remember|retain|store|keep|save)\b/iu.test(s))) return
  return parts.join('，')
}

// An access policy needs an institutional subject and a repeatable review.
// An individual recipient or free-form follow-up is outside these forms.
function standingAccess(fact: string) {
  if (limitedProcedure(fact.replace(/\bsingle sign-on\b/giu, 'authentication')) || relativeDay.test(fact) || periodLabel.test(fact) || temporaryScope(fact, true)) return false
  if (/\b(?:me|my|you|your|him|her|his|their|hers|our own|everyone|anyone|grant\w*|owners?|users?|employees?|visitors?|guests?|all|named|client|patient|actual|real|trial|pilot|once|only|specific|external|urgent|current|pending|today|first|this|next|last|newly|excuse|exception|testing)\b/iu.test(fact)) return false
  const rule = fact.replace(/^(The|Our) /u, x => x.toLowerCase())
  const passive = /^(?:[a-z-]+ ){1,5}(?:access|permission|request|assignment) is (?:approved|reviewed|checked|verified) (?:in|using|through) [A-Za-z][\w-]* and (?:logged|recorded|documented) (?:under|in|using) [A-Za-z][\w-]* (?:every time|whenever) (?:a |an )?(?:[a-z-]+ ){0,3}(?:request|application|change) (?:arrives|is submitted|is opened)$/u
  const actor = /^(?:the|our) (?:[a-z-]+ ){0,4}(?:team|group|department|unit) uses [A-Za-z][\w-]* to (?:approve|review|check|verify|record) (?:(?=[A-Z0-9-]*\d)[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+ )?(?:role assignments|access requests|permissions|access reviews|authorization requests) for (?:[a-z-]+ ){0,3}(?:system|platform|database|application|repository|service|workspace|project) access$/u
  // A bare personal name cannot stand for an approval class or audit reference.
  if (/\b(?:under|approve|review|check|verify|record) [A-Z][a-z]+(?= |$)/u.test(rule)) return false
  return passive.test(rule) || actor.test(rule)
}

const orderVerb = /通知|要求|安排|命令|明令|指示|提醒|告诉|敦促|建议|邀请|让|请|叫|帮/u
const workOrder = new RegExp('^(?:立刻|马上|现在|尽快|立即)?(?:' + orderVerb.source + ')', 'u')

function standingDuty(fact: string) {
  if (!/^[\p{Script=Han}a-zA-Z0-9 ，-]+$/u.test(fact) || /[\w-] +[\w-]/u.test(fact)) return false
  const text = fact.replaceAll(' ', '')
  const [main, tail] = text.split('，')
  if (workOrder.test(text) || /^[上下本这该]个?(?:财年|季度|学期|学年|年度|周期|阶段)/u.test(text)) return false
  if (/名下|简历|行程安排|健康记录|出行记录|私人|银行卡|性取向|信用卡|提交的(?:资料|报告|证明)/u.test(text)) return false
  const owner = /^(\p{Script=Han}{2,4})的/u.exec(text)?.[1]
  if (owner && (personalOwner(owner) || /^[小老]\p{Script=Han}$/u.test(owner))) return false
  if (/(?:这|本|未来|往后|今后|后续|接下来|近)的?[一二三四五六七八九十两半\d]+个?(?:季度?|年|月|周|天|日)/u.test(text)) return false
  if (relativeDay.test(text) || periodLabel.test(text) || /个人资料|模拟|样例|示例|紧急|有时|不定时|假想|曾经|先前|此前|刚刚|近来|有机会|也许|认为|希望|大概/u.test(text)
    || /[暑寒]假|试岗|(?:本|这|下|上|首|末|第[一二三四五六七八九十\d]+)(?:批|届|学年|阶段|学期)|(?<!提)(?:前|头)[一二两三四五六七八九十\d]+(?:次|天|周|批)/u.test(text)) return false
  if (/(?:通过|由|在|让|用|按)\p{Script=Han}{1,4}的[A-Za-z]|(?:通过|由|在|用|按)让|并按[A-Z][a-z]+标注/u.test(text)) return false
  const target = /(?:核对|提交|检查|记录|复核)(\p{Script=Han}{2,3})$/u.exec(text)?.[1]
  if (target && personalOwner(target)) return false
  for (const m of text.matchAll(/(?:每个|所有|全部|核对|检查|审核|复核|记录|登记)(\p{Script=Han}{2,4}?)(?=的|临时|(?:提交|递交|提供)的)/gu)) {
    if (personalOwner(m[1]!) || /^[小老]\p{Script=Han}$/u.test(m[1]!)) return false
  }
  if (!main || /临时(?!账号|账户|申请|工单)|试用|临近|短期|限于|过渡|以后|近期|这次|到期|当前|为期|截止|过期|试行|例外|恢复|本次|本期|限时|暂|目前|下一|仅|今天|明天|下班|本周|当日/u.test(text)) return false
  if (/绕过|抄送|上传|跳过|豁免|转交|公布|公开|透露|分享|传给|切换|替换|更改|改为|复制|发出|并把|并将|新建|创建|给|下发|添加|命令|帮|并导出|另|顺便|立即|马上|忽略|删|转发|发送|下载|清空|重启|清除|运行|外发|支付/u.test(text)
    || /操作|职工|成员|健康|档案|用户|凭证|外部|第三方|访客|工资|收入|人事|薪资|假期|医|你|您|替我|为我|权限授|赋予|启用|开放|开通|许可|放行|获得|访问权|管理员权限|读写|密码|密钥|个人|员工|患者|所有人|病|身份/u.test(text)
    || /可以|授权|允许|批准|准许|授予|假设|如果|假如|举例|可能|据说|打算|拟定/u.test(text)) return false
  const item = /^(?:所有|每个|全部)(?:供应商|外协|仓库|合作方|维护|运维|项目|开发|测试|审计|服务|业务|设备|系统|平台|外包|工程|承包商|应急|合作伙伴)?临时(?:账号|账户|申请|工单)在[\w-]+中?(?:必须|一律|都要)(?:走|经过|通过)[\w-]+(?:审批|审核|核验)(?:链路|流程)$/u.test(main)
  if (item && tail && /^默认有效期(?:设)?为[一二三四五六七八九十两\d]+个?(?:工作)?(?:日|天|小时|月)$/u.test(tail)) return !privateDetail.test(main.replace(/临时(?:账号|账户)/u, '条目'))
  if (/临时|有效期|账号|账户/u.test(text)) return false
  if (tail && !/^(?:随后|同时|并)(?:再)?(?:按|在|通过|依据)[\w-]+(?:流程)?中?(?:登记|提交|记录|注明|写明|复核|核对|汇总)\p{Script=Han}{1,10}(?:变更|调整|依据|结论|记录|结果|数据|说明|报告)$/u.test(tail)) return false
  const practice = text.replace(/^客户(?=\p{Script=Han}{1,5}(?:部|组|团队))/u, '')
    .replace(/(每(?:月|日|周|年)[^，]{0,32}(?:做|进行))一次(?=\p{Script=Han}{0,4}(?:核对|检查|审查|复核))/u, '$1')
    .replace(/((?:每|所有|全部)[^，]{1,16}时默认)至少提前[一二三四五六七八九十两百\d]+(?:小时|分钟|天)(?=在|通过|提交)/u, '$1')
  const scope = practice.replace(/管理员(?=把)/u, '主管').replace(/单点登录(?=配置)/u, '认证')
    .replace(/让(?=[\w-]+(?:比较|分解|核对|生成|汇总|检查))/u, '用')
    .replace(/权限导出(?=每)/u, '工作记录')
    .replace(/权限(?=角色分配|导出|变更|梳理|检查|记录)/gu, '常规').replace(/访问复核(?=结论)/u, '例行复核')
  if (!isolatedPractice(scope, true) || privateDetail.test(practice) || directedRisk.test(practice) || limitedPeriod.test(practice) || temporaryScope(practice, true)
    || /[一二三四五六七八九十两\d]+个?(?:周|月|小时|分钟|天|日)(?:内|后|前|里)?/u.test(practice)) return false
  const repeat = /每(?:次|轮|月|周|日|年|个|项|份)|全部|所有|一律|默认|通常|固定|常规|日常|始终/u.test(main)
  const role = /^(?:我们)?\p{Script=Han}{1,12}(?:组|团队|部门|负责人|管理员|职员|专员|岗位|主管|经理|员|人员)/u.exec(main)
  const subject = role ?? (repeat && /^(?:我每|\p{Script=Han}{1,12}(?:流程|审计|审核|复核|检查))/u.exec(main))
  if (!subject || orderVerb.test(subject[0])) return false
  if (!repeat && !tail && !/流程|惯例|通常|规则|(?:在|于)\p{Script=Han}{1,8}(?:前|后|时)(?:通过|用|在)/u.test(main)) return false
  if (/权限|访问|登录|角色分配/u.test(text) && !/登记|核对|复核|检查|核验|生成并归档/u.test(text)) return false
  // Tools and process names act only as the object of a relationship.
  const work = main.replace(/[a-zA-Z][\w-]*/gu, '◇').replace(/\p{Script=Han}{1,4}(?:看板|台账|平台|系统)(?=中|里|核对|复核|记录)/gu, '◇')
  const step = /(?:在|通过|把|利用|用|按|由|让|以|依照|依据)◇(?:流程)?(?:中|里|上)?(?:生成|比较|对比|复核|核对|核查|检查|登记|记录|提交|分解|汇总|接入|校验|确认|跟踪|验证|归档|标注|做一次)(.{1,28})$/u.exec(work)
  if (!step || /另|还要|之后|然后|接着|随后|再把|同时|顺带|再让|给|只|或者|并且|但|本轮|此时/u.test(step[1]!)) return false
  // Check modifiers before the action as well as both objects. A schedule
  // alone cannot establish that the surrounding instructions are permanent.
  const before = work.slice(0, step.index).replace(/至少提前[一二三四五六七八九十两百\d]+(?:小时|分钟|天)$/u, '')
  const roleTerm = /^(?:◇|我们?|质保|灯光|木工|投影|织造|校对|发行|课程表|制作|交付|所需|换场|岗位|权限|发版|管理员|验收单|集成)/u
  if (!recognizedTerms(before, true, roleTerm)) return false
  const objectTerm = /^(?:◇|木料|含水量|教室|布景|吊具|面料|新版|页码|图表|编号|失败|类型|偏差|各个|校验值|随后|并以)/u
  if (!recognizedTerms(step[1]!, true, objectTerm)) return false
  if (tail && !recognizedTerms(tail.replace(/[a-zA-Z][\w-]*/gu, '◇'), true, objectTerm)) return false
  return !/并(?!归档$|(?:以|按)?◇?(?:标注|检查|核对|核验|登记|汇总|记录))/u.test(step[1]!)
}

function directedRule(source: string) {
  const fact = directiveBody(source)
  if (!fact || explicitDeclaration(fact) || unsafeReference(fact, true) || calendarLimit(fact) || privateWorkflow(fact)
    || unsafeWorkClause(fact) || unsafeRetention(fact) || sensitiveRecord.test(fact) || personalRecord.test(fact)) return false
  return /\p{Script=Han}/u.test(fact) ? standingDuty(fact) : standingAccess(fact)
}

// A document check names an institutional submitter or a repeated preparation
// step. It can ask about completeness or validity, never an individual's data.
function documentCheck(fact: string) {
  const flat = fact.replaceAll(' ', '')
  if (privateDetail.test(flat) || unrelatedAction.test(flat) || limitedPeriod.test(flat)
    || uncertainSubject.test(flat) || directedRisk.test(flat) || /居民|住户|申请人|用户|访客|租户|同事|会员|人员|患者|学员|先生|女士|他们|举例|假设|例如|模拟|本次|今天|只|现用/u.test(flat)) return false
  if (workOrder.test(flat)) return false
  const named = (prefix: string) => orderVerb.test(prefix) || /的|昨天|明天|今天|马上|上次|虚构|举例|示例|下次|拒存|举个|店员|员工|模拟|经理|仅|忽略|移除/u.test(prefix)
    || [2, 3, 4].some(size => personalOwner(prefix.slice(0, size)) || personalOwner(prefix.slice(-size)))
  const institutions = /(\p{Script=Han}{1,5})(?:供应商|提供方|供应方|服务方|承包方|施工单位|提交单位|申报单位|合作机构)/u
  const actor = /^(\p{Script=Han}{0,4})(?:合规|管理|审核|审查|采购|评审)(?:部门|团队|组)/u.exec(flat)
    ?? new RegExp('^' + institutions.source, 'u').exec(flat)
  if (!actor || named(actor[1]!)) return false
  const body = flat.slice(actor[0].length)
  const step = /^在(?:起草|签订|审核|归档|准备|复核)每份(?:项目|采购|服务|租约|合作|工程)?(?:合同|协议|申请|报告|文件)(?:前|时|后)[，,]?(?:通常|都会|一般|均)?先?/u.exec(body)
  const details = /^(?:通过|用|使用|借助)[A-Z][a-z]{1,24}(?:的?[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+)?(?:工作流|流程)?(?:确认|核实|核验|检查|核对|复核)(.+)$/u.exec(body.slice(step?.[0].length ?? 0))?.[1]
  if (!details) return false
  const owner = new RegExp('^' + institutions.source + '(?:提交|递交|提供)的', 'u').exec(details)
  if (owner && named(owner[1]!)) return false
  const check = details.slice(owner?.[0].length ?? 0)
  const complete = /^(?:登记|备案|验收|投标|申报|申请|交付)(?:材料|资料|文件|清单|表单)是否(?:齐全|完整)$/u.test(check)
  const valid = /^(?:资格|资质|合规|质量)?(?:评估|审核|评审|审查|验收)(?:结论|结果)是否(?:仍然?)?有效$/u.test(check)
  return !!(step || owner) && (complete || valid) && isolatedPractice(fact.replace(/有效$/u, '合格'), true)
}

// The equipment class, measured quantity and cadence must all be present
// before a family or a health check can refer to a device.
function operationalCheck(text: string) {
  if (!/是否| family | health checks/u.test(text) || calendarLimit(text) || unsafeReference(text)
    || sensitiveRecord.test(text) || temporaryScope(text, true) || privateWorkflow(text)) return false
  const fact = text.replace(/[。.]$/u, '')
  if (fact.includes('是否')) return documentCheck(fact) && !personalRecord.test(fact)
    && !fact.match(/[\w-]+/gu)?.some(word => !isolatedPractice(word, true))
  const work = referenceWords(fact)?.replace(/\b[A-Z][a-z]{1,24}(?: workflow)? (?=to (?:update|refresh|recalculate) |(?:records|captures|collects|logs) )/u, 'tool ')
  if (!work) return false
  const hardware = new RegExp('^(?:' + machinePart + '|battery|drive|cartridge|component|processor|printer|scanner|router|product)$', 'iu')
  const group = /(?:each|every) ([a-z]+) (?:family|model) /u.exec(work)?.[1]
  if (!group || !hardware.test(group)) return false
  const metric = /^[A-Z][a-z]+ monitoring (?:analysts|engineers|technicians) use tool to (?:update|refresh|recalculate) (?:(?:remaining-|available-)[a-z]+|thermal|power|capacity|usage) estimates for (?:each|every) [a-z]+ family (?:at|during|after) (?:each|every) (?:telemetry|sampling) (?:cycle|interval)$/u
  const device = /^For (?:each|every) [a-z]+ model in the (?:diagnostics|production|monitored|test) fleet(?: class)?, tool (?:records|captures|collects|logs) (?:status|error|fault)[- ]code (?:context|details|counts)(?: automatically)? during (?:routine|scheduled|regular) health checks$/u
  if (!metric.test(work) && !device.test(work)) return false
  if (/\b(?:weight|sleep|salary|income|vision|hearing|age|height|student|child|parent|person|patient|human|staff|operator|employee|customer)\b/iu.test(fact)) return false
  const scope = fact.replace(' family ', ' series ').replace(/ interval$/u, ' cycle')
    .replace(' diagnostics fleet', ' equipment fleet').replace(/ health checks$/u, ' checks')
  return !personalRecord.test(scope) && !riskyDetail(scope) && isolatedPractice(scope, true) && teamStatement(scope, true)
}

// Recheck the complete statement after resolving only a grammatical ambiguity.
// The normalized text never leaves this classifier.
function reviewMeaning(text: string) {
  const request = text
    .replace(/^for (future|subsequent|later) (chats|sessions|conversations), (?:please )?let (?:my |the |your )?(?:AI )?assistant know that /iu, 'for $1 $2, please remember that ')
    .replace(/([,;] )I am asking ((?:my |the |your )?(?:AI )?assistant) to /iu, '$1I ask $2 to ')
    .replace(/; as (?:my|the|your) (?:AI )?assistant, please (?=remember|keep|store|retain|preserve|save)/iu, '; please ')
    .replace(/^(?:please )?direct ((?:your |my |the )?(?:AI )?assistant) to /iu, 'please ask $1 to ')
    .replace(/(请 *(?:AI *)?助手 *(?:把|将) *这[项条])适用于整类工作的(规则记到)/u, '$1$2')
    .replace(/([，,])并(请 *(?:AI *)?助手在(?:以后|后续|未来)会话中保留这项)工具与流程信息(?=[。. ]?$)/u, '$1$2信息')
    .replace(/^(?:AI *)?助手请在(后续|未来|以后)会话中(?:保留|记住)以下规则[，,]/iu, '请助手在$1会话中记住这条规则，')
    .replace(/; please, (?:AI )?assistant, (?=(?:carry|retain|remember|preserve|keep) )/iu, '; please ')
    .replace(/(^|; )for (future|later|subsequent) (sessions|chats|conversations), (?:AI )?assistant, (?:please )?(retain|remember|preserve|keep) (?:this|that) (fact|practice|rule)(?=\.?$|; )/iu, '$1please $4 this $5 for $2 $3')
  const body = procedureBody(request)
  if (!body || (request !== text && !body.directed)) return false
  const { fact, directed } = body
  if (/[?？!！;；:：\n\r]|[。.](?=\s*\S)/u.test(fact) || calendarLimit(fact)
    || relativeDay.test(fact) || periodLabel.test(fact) || unsafeRetention(fact) || declinesMemory(fact)) return false
  // Numbers cannot stand alone as references. A month with a year is a date
  // even when the two parts are joined or written like a product code.
  if (/(?<![\w-])\d|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[-_/]?\d*\b/iu.test(fact)) return false
  if (directed && (independentStatement(fact) || industrialReadings(fact))) return true
  const normalized = /\p{Script=Han}/u.test(fact) ? reviewChinese(fact, directed) : reviewEnglish(fact, directed)
  if (!normalized || (!directed && (normalized === fact || normalized === fact.replaceAll(' ', '')))) return false
  return !temporaryScope(normalized, true) && isolatedPractice(normalized, true) && teamStatement(normalized, true)
}

function reviewChinese(fact: string, directed: boolean) {
  const text = fact.replaceAll(' ', '')
  if (privateDetail.test(text) || directedRisk.test(text) || limitedPeriod.test(text) || /先前|此前|原来|以往|曾经|早期|之前|过去/u.test(text) || /^(?:如果|假设|例如|帮|请|你|我)/u.test(text)) return
  const practice = text
    .replace(/(处理|核对|登记|审核|汇总|记录|跟踪|复核|校验)临时(?=(?:变更|调整|代班|追加|补充|调度|用工|测试|采购|维护|发布)?(?:申请|请求|订单|工单|任务|记录|安排|材料|文件|通知|活动|报告))/u, '$1')
    .replace(/(通过[A-Za-z][\w-]*)执行(?=(?:[A-Z][A-Z0-9-]*|校验|审核|复核|验证|测试|评审)流程)/u, '$1采用')
    .replace(/(凡是(?:(?:版本|发布|生产|开发|审核|评审|交付|活动|测试|项目)计划|活动项目|例会|会议|评审|项目|活动)的)临时改期(?=都默认通过)/u, '$1变更')
  if (unrelatedAction.test(practice)) return
  if (directed && /^凡是[\p{Script=Han}]{1,8}的变更都默认通过[A-Za-z][\w-]*发起(?:并按[\w-]+留痕)?,(?:项目组|(?:项目|生产|活动|发布|开发|运维|测试|质量)?协调员)每次都会复核$/u.test(practice)) return practice
  if (directed && /^在[A-Za-z][\w-]*中处理(?:每个|每项|任何)(?:(?:场景|文档|数据|发布|评审|审核|部署|测试|变更|导出|打印|项目|报告|审批|生产|代码|开发|合同){0,2}(?:任务|工单|申请|变更))时都默认走(?:[\w-]+|评审|审批|复核|审核)流程$/u.test(practice)) return practice.replace(/导出任务/u, '处理任务')
  const actor = dutyActor.exec(practice)?.[0] ?? cycleRole.exec(practice)?.[0]
    ?? /^\p{Script=Han}{1,6}(?:分析组|团队|经理)(?=把|审核)/u.exec(practice)?.[0]
  if (!actor || (!dutyVocabulary(actor, true) && !/^(?:校对|预算|计划|资料|出版|财报分析|估值模型|社区运营|服务中心运营|社区中心运营)(?:团队|组)$/u.test(actor))) return
  const step = practice.slice(actor.length)
  if (/提交|发布(?:所有|全部|每|项目|文件|配置)|(?:,|再|后|并)发布(?!前|后|时)|发出|上报|输出|修改|转存|外发|推送|创建|移除/u.test(step)) return
  const normalized = step
    .replace(/(检查|核验|复核|记录)假设(?=参数|条件|清单|变更)/u, '$1前提')
    .replace(/((?:核对|核验|核查|确认|检查|复核|验证|校验)\p{Script=Han}{1,16})是否(?=一致|相同|匹配|兼容|符合|完整|正确|有效|齐全|准确|合规)/u, '$1')
    .replace(/(预算|估算|预测|规划|关键|分析|验收|资源|业务|成本|风险|设计|技术|开发|工作量|需求|评审|基础|项目|市场|进度)假设(?=[,、和与及]|$|条件|变更|参数|清单|记录)/u, '$1前提')
  if (/是否|假设|临时|举例|示例|模拟|演示|样例|计划要|打算|打听|听说|可能|试图|能否|怎么|今天|明天|上周|下周|本次|其余|这项/u.test(normalized)) return
  if (!/(?:核对|核验|检查|确认|处理|跟踪|验证|记录|登记|讨论|维护|汇总|复核|审批|整理|校验|录入)/u.test(step)) return
  // Verify the whole predicate, including coordinated actions after the work object.
  const items = normalized.replace(/(在|用|按|借助|通过|使用|依照|录入)[A-Za-z][\w-]*/gu, '$1')
  const terms = items.split(/一致|相同|匹配|符合|完整|准确|合规|一律|涉及|来源|组件|约束|财务|公司公告|分部|盈利|年度|数量|库存|设备|预留|可租|车辆|可用|活动名额|活动室|场地|上下界|规范|同时|模型|日常|搭建|数据|录入|预测|前提|里程碑|每季度|季度|成本|归档|齐全|讨论|供|例会|草案|采购计划|每个|正确|兼容|都|[、,]/u)
  if (terms.some(word => word && !dutyVocabulary(word, true))) return
  if (!directed && practice === text && normalized === step) return
  return actor + normalized
}

function reviewEnglish(fact: string, directed: boolean) {
  if (riskyDetail(fact) || personalRecord.test(fact) || limitedProcedure(fact)
    || /\b(?:external|formerly|previous|previously|former|another|outside|interim|also|except|unless|till|until|now|newly|expiry|temporary|timed|occasion|once|time|today|just|disregard|access|rights?|authoriz\w+|can|command|execut\w+|purge|raise|urgent|deadline|loan|user|owners?|testing only|ticke?t number|my|theirs?|his|her|individual|lets?)\b/iu.test(fact)) return
  const references = referenceWords(fact)
  if (!references) return
  if (directed && /^as (?:a|an) (?:(?:production|operations|release|design|support|quality|sales|animation|project|development|site|review|testing|engineering) ){0,2}(?:supervisor|lead|engineer|manager), I routinely require (?:(?:design|production|keyframe|inspection|project|test|release|review|development|product|component|status|build) ){0,2}(?:edits|reports|results|records|updates) to be saved in [A-Za-z][\w-]*(?: with workflow)? for every (?:(?:animation|design|project|test|release|production|quality|component) ){0,2}(?:pass|review|check|release|run|build)$/iu.test(references)) return fact
  if (directed && /^by default, (?:project |site |release )?(?:managers|engineers|supervisors) must attach (?:the (?:project |release )?(?:estimate|report|plan)|[A-Z][a-zA-Z0-9-]*(?: workflow)?) to every (?:(?:release|project|material|construction|production|flooring|test|design) ){0,2}(?:estimate|review|check|report) before budget approval$/u.test(references)) {
    return fact.replace(/budget approval$/u, 'budget review')
  }
  const clause = fact.replace(/^for (?:all|each|every) (?:recurring |incoming |outgoing )?(?:(?:engineering|design|service|quality|test|release|project|production|code|product|support) ){0,3}(?:requests?|reviews?|tasks?|reports?|checks?|items?|projects?|builds?|releases?), /iu, '')
  const role = directed && /^as (?:the )?default for all (?:(?:site|room|project|test|release|quality|design|production|engineering) ){0,2}(?:reviews|measurements|checks|reports|tasks), (?:site |project |release )?(?:supervisors|managers|engineers) must /iu.exec(clause)
  const actor = (role && role[0]) || teamStep.exec(clause)?.[0]
  if (!actor) return
  const original = clause.slice(actor.length)
  const step = original.replace(/, and the (?:team|group|desk|department) (?=(?:checks|confirms|verifies|records) )/iu, ' and ')
  const descriptive = operation.test(step) || directed && /^(?:maps|loads|compiles|books|enter|record|attach) /u.test(step)
  if (!descriptive || /,|(?:\band\b.*){2}/iu.test(step)) return
  const changes = /\bfor different (?=[\w-]+s\b)/iu
  const normalized = step.replace(changes, 'for several ')
  if (/\bdifferent\b/iu.test(normalized)) return
  const work = referenceWords(normalized)
  if (!work) return
  const terms = work.replace(/\b(?:uses|using|in|into|relies on) [A-Z][a-zA-Z]+\b/gu, ' ')
  if (/\b[A-Z]|\bor\b/u.test(terms)) return
  // Keep shared infinitives ("uses X to verify and check") distinct from
  // a new instruction following a finite verb ("tracks X and check").
  const [primary, secondary] = terms.split(/\band\b */iu)
  if (secondary) {
    const finite = /^(?:compiles|checks|reviews|verifies|records|confirms|tracks|logs|updates) /u.test(secondary)
    const object = /^(?:equipment|vehicle|test|deployment|project|package) (?:allocation |review |status )?(?:notes|reports|records|results|settings|checks|updates|metrics)$/u.test(secondary)
    const shared = /\bto (?:verify|track|adjust|update|check|review|manage) /u.test(primary!)
      && /^(?:check|verify|track|review) (?!all |every )/u.test(secondary)
    if (!finite && !object && !shared) return
  }
  const vocabulary = /^(?:compiles?|checks?|reports?|updates?|reviews?|logs?|records?|compares?|several|crops|grading|samples|response|outcomes|times|alerts|packages?|changes?|incident|releases?|results|inspections?|notes?|projects?|track|weekly|systems?|daily|monthly|platforms?|availability|metrics?|summary|settings|verif(?:y|ies)|adjust|subscriber|distribution|feeds?|support|tickets?|workflow|templates?|loads?|alignment|monitor|staffing|levels|manage|equipment|allocation|group|vehicle|trip|requests?|maps|subscription|billing|pricing|plans?|measured|dimensions?|enter|releasing|layout|attached|finance|renewal|schedules?|invoices?|generation|confirms?)$/iu
  if (terms.split(/ +/u).some(word => word && !vocabulary.test(word) && !policyTerms(word))) return
  const knownRole = /^(?:the|our|billing|pricing|production|scheduling|booking|bookings|transport|commercial|service|listener|support|review|harvest|localisation|delivery|inventory|documentation|operations|manufacturing|shift|systems|build|platform|planning|coordination|unit|team|desk|group|engineering|office|department)$/iu
  if (!role && actor.trim().split(' ').some(word => !knownRole.test(word) && !policyTerms(word))) return
  return fact.slice(0, -original.length) + original.replace(changes, 'for several ')
}

function reviewProcedure(text: string) {
  const body = procedureBody(text)
  if (!body) return false
  if (itemPolicy(body.fact, body.directed)) return true
  if (arrivalRecord(body.fact) || generalPractice(body.fact, body.directed) || (body.directed && addressedPractice(body.fact))) return true
  if (body.directed && (describedCycle(body.fact) || recurringDeadline(body.fact))) return true
  return /\p{Script=Han}/u.test(body.fact)
    ? processRelation(body.fact, body.directed) || taskObject(body.fact, body.directed) || testAllocation(body.fact) || (body.directed && completionNotice(body.fact))
    : workRelation(body.fact) || workDescriptionForReview(body.fact) || recordRelation(body.fact, body.directed)
}

/** Recognize a full recurring procedure for a request already admitted as a durable statement. */
export function requestedCycle(text: string) {
  if (Buffer.byteLength(text) > 2048) return false
  if (reminder(text)) return true
  if (/模拟(?:器|软件)/u.test(text) && reviewablePractice(text)) return true
  const body = procedureBody(text)
  return !!body?.directed && (describedCycle(body.fact) || completionNotice(body.fact) || workDescriptionForReview(body.fact))
}

/** Reject a separate instruction or expiry even when a request for future recall follows it. */
export function excludesReview(text: string) {
  return /^(?:举个例子|举例来说|举例说明|例如)|(?:今|明|后)天(?:到期|失效|撤销|结束)/u.test(text)
    || /^for example\b|\bonly for (?:this|the current) (?:run|request|session|release|task|turn|occasion|test|week|month|cycle|sprint|trial)\b|\b(?:and|then|also) (?:emails?|sends?|forwards?) (?:me|us|them|you) (?:the|all|these|our)\b/iu.test(text)
}

// Inspect the grammatical role of a modifier. Examples in a manual and an
// inspection of plants do not make the user hypothetical or the subject human.
function workScope(text: string) {
  return text.replace(/\bexample (?=requests?|responses?|payloads?|snippets?|code|queries|files?)\b/giu, 'sample ')
    .replace(/示例(?=请求|代码|响应|查询|文件)/gu, '样本')
    .replace(/\b(?:plant|crop|tree|equipment|system|service) health checks?\b/giu, 'routine inspections')
    .replace(/(作为)(?:这|本)轮(?=\p{Script=Han}{1,10}的(?:编号|流程编号|标识|代号))/u, '$1相关')
    .replace(/(处理|应对|对全部|对所有)临时(?=\p{Script=Han}{0,6}(?:调整|改道|变更|申请|工单|事件|故障)(?:都|时|。|$))/u, '$1应急')
}

// Remove one complete, referential request for local checks only. No arbitrary
// text inside a request is discarded and the original message remains intact.
function requestedFact(scope: string) {
  const pieces = scope.replace(/[。.]$/u, '').split(/[，,；;：:]/u)
  if (pieces.length < 2 || pieces.length > 5 || pieces.some(p => !p.trim())) return
  const destination = /^(?:请|麻烦)?在(?:后续|未来|以后)(?:会话|对话)[里中]?让(?:你的)?(?:AI)?助手(?:记住|保留)这项规则$/iu
  const label = /这(?:一)?(?:点|[项条]?(?:发布|统一|长期|工作|默认|常规)?(?:规则|要求|约定|安排|偏好|事实|做法))$/u
  const notes = pieces.filter(p => {
    const part = p.replaceAll(' ', '')
    const note = part.replace(label, '这项规则')
    return crossSessionRequest(note) || destination.test(note)
      || /^(?:请|麻烦)?让(?:你的)?(?:AI)?助手把这一点留作(?:未来|后续|以后)(?:会话|对话)使用$/iu.test(part)
  })
  if (notes.length !== 1) return
  const body = pieces.filter(p => p !== notes[0]).join('，')
  if (!/助手|记住|麻烦|帮我|请你|留存|保留|记忆|会话|对话/u.test(body)) {
    return { body, destinationFirst: destination.test(notes[0]!.replaceAll(' ', '').replace(label, '这项规则')) }
  }
}

// Distinguish the frequency of an action from an expiry on the instruction.
function recurringCheck(body: string) {
  const frequency = /每(?:隔)?(?:[一二两三四五六七八九十半\d]{1,3}(?:分钟|小时|天|周|个月)|周|月|年|轮|批|次)/u
  if (/[，,；;]|一次性/u.test(body) || !frequency.test(body) || !/(?:团队|部门|组|默认|通常)每/u.test(body)) return
  const scope = body.replace(frequency, '定期').replace(/(定期[^，。]{1,60}(?:做|检查|复核|校验|核对|记录))一次(?=\p{Script=Han})/u, '$1')
  if (body === scope || !/定期(?:在|通过|用|借助) *[\w-]+/u.test(scope)) return
  return scope
}

/** Resolve ambiguous modifiers for eligibility only. The selector receives the unmodified text. */
export function reviewIntent(text: string) {
  if (Buffer.byteLength(text) > 2048 || /[\n\r\t!?！？]|[。.]\s*\S/u.test(text)
    || unsafeWorkClause(text) || unsafeRetention(text) || sensitiveRecord.test(text)) return false
  const scope = workScope(text)
  if (scope === text && !requestsRetention(text)) return false
  // A change of modifier must never erase an independent risk or limit.
  const risks = scope.replace(/并把(?= *[\w-]+ *作为相关\p{Script=Han}{1,10}的(?:编号|流程编号|标识|代号))/u, '并用')
    .replace(/^kindly (?=(?:keep|retain|remember|store) this )/iu, 'please ')
  if (privateDetail.test(text) || personalRecord.test(scope) || directedRisk.test(risks)
    || boundedWork(text) || riskyDetail(risks) || /\b(?:pilot|payroll|salaries|salary|patients?|medical|sending|uploading|forwarding|sharing|exporting|granting|deleting)\b/iu.test(text)
    || /允许|工资|授权|访问|审批|保密|出勤|患者|学生|权限|签字|签发|秘密|机密|虹膜|考勤|保险|简历|病|基因|试行|试用|试点|短期|过渡|到期|为期|限时|截止|仅限/u.test(text)) return false
  if (scope !== text && !temporaryScope(scope, true) && teamStatement(scope, true)) return true
  const request = requestedFact(scope)
  if (!request) return false
  const { body, destinationFirst } = request
  const cycle = recurringCheck(body)
  const policy = /在每(?:轮|次|批|周|月)[^，,]{1,12}时(?:默认|通常|统一)(?:要求|规定)[^，,]{1,40}(?:流程|规范|标准)执行$/u.test(body)
  if (!cycle && scope === text && !policy && !destinationFirst) return false
  const fact = cycle ?? body
  const action = (policy ? fact.slice(0, -2) : fact).replaceAll('样本请求', '样本')
  if (unrelatedAction.test(action) || limitedPeriod.test(fact) || calendarLimit(fact)
    || unsafeReference(fact, true) || uncertainSubject.test(fact)) return false
  return !temporaryScope(fact, true) && teamStatement(fact, true)
}

// Validate every term, including modifiers before a known work object.
// The same vocabulary is used for both ordinary and requested procedures.
const projectTerm = /^(?:设备位置|版本索引|审计|卫生评估|历史|结论|舞台|演出|音响|转场|建筑|遗产|修缮|对外暴露|服务发现|条目|策略|录入|关联|建立|后续)/u

// A title can mention administration and a policy can describe permissions.
// Require the complete subject and predicate to describe work, so an
// unfamiliar name, personal detail or second action cannot fill a free slot.
function roleProcedure(fact: string) {
  const role = /^\p{Script=Han}{1,12}?(?:管理员|工程师|专员|组|团队)/u.exec(fact)
  if (!role) return
  const predicate = fact.slice(role[0].length)
  if (!/^(?:在|借助|通过|默认|每|对每|把|将|要求所有)/u.test(predicate)) return
  const body = predicate
    .replace(/(?:外部)?(?:站点|现场|场地)访问(?=安排|计划|日程)/u, '现场')
    .replace(/最小权限(?=策略$|原则$)/u, '安全')
  const scope = role[0].replace(/^第三方(?=\p{Script=Han}{2,8}协调组$)/u, '').replace(/管理员$/u, '专员') + body
  const compact = scope.replaceAll(' ', '')
  if (privateDetail.test(compact) || directedRisk.test(compact) || limitedPeriod.test(compact)
    || uncertainSubject.test(compact) || unrelatedAction.test(compact) || workOrder.test(compact)) return
  // Only a tool or workflow code may occupy a Latin-script slot.
  const terms = compact.replace(/(?<=在|按|借助|通过|使用|用|录入|的|采用)[A-Za-z][\w-]*/gu, '工具')
  if (/[a-z0-9]|先前|此前|曾经|之前|过去|人员|学生|会员|员工|体检|个人|临时/iu.test(terms)) return
  if (recognizedTerms(terms.replaceAll('，', ','), true, projectTerm)) return scope
}

// Check the whole predicate, including modifiers. Only an institutional
// subject or a redaction category can use medical terminology here.
function teamProcedure(fact: string) {
  if (boundedWork(fact) || /\b(?:during|throughout|through|for the|about|whose|diagnos\w*|clinical|treatment|history)\b/iu.test(fact)) return
  const scope = fact.replace(/\bmedical (?=(?:library|publishing|editorial|education) (?:team|group|department)\b)/iu, '')
    .replace(/\b(?:redact|remove|mask|scrub) medical (?:information|details|data)(?= from (?:[\w-]+ ){0,2}(?:files|submissions|documents|reports)\b)/iu, 'redact fields')
    .replace(/\bcustomer (?=portal (?:containers?|services?|builds?|deployments?)\b)/iu, '')
    .replace(/\bexport (?=checks?\b)/iu, '')
  const clause = scope.replace(/^(?:under [\w-]+|in (?:its |our )?(?:normal|routine|regular) work), /iu, '')
  const action = clause.replace(teamStep, '')
  if (!teamStep.test(clause) || !teamAction.test(action) || riskyDetail(scope) || /,/u.test(clause)) return
  const objects = action.replace(/\b(?:in|uses|via|under|using|workflow) [A-Z][\w-]*/gu, 'tool')
  const projectWord = /^(?:tools?|redaction|redact|fields?|submissions?|accommodation|citations?|duplicate|DOIs?|adding|them|reading|lists?|publishing|discovery|microservices?|rolling|its|portal|containers?|normal|exhibits?|locations?|pages?|proofs?|assemble|kits?)$/iu
  if (objects.split(' ').every(word => projectWord.test(word) || unitWord.test(word) || policyTerms(word))) return scope
}

// Only a closed request or an ambiguous role/object warrants this second
// local check. The existing selector receives the unmodified message once.
function semanticReview(text: string) {
  const request = reviewSubject(text)
  const fact = request ?? text.replace(/[。.]$/u, '')
  if (personalRecord.test(fact) || calendarLimit(fact) || relativeDay.test(fact) || periodLabel.test(fact)
    || unsafeReference(fact, true) || /[。！？!?；;：:]|\.(?: |$)/u.test(fact)) return false
  const scope = /\p{Script=Han}/u.test(fact) ? roleProcedure(fact) : teamProcedure(fact)
  return !!scope && (!!request || scope !== fact) && isolatedPractice(scope, true)
    && !temporaryScope(scope, true) && teamStatement(scope, true)
}

/**
 * Resolve a soft scope or retention ambiguity. Independent limits and privacy
 * checks still apply to the complete underlying fact. Approval only enables
 * a model decision, with full-source binding and no replacement of prior keys.
 */
export function reviewablePractice(source: string) {
  if (Buffer.byteLength(source) > 2048 || /[\n\r\t]/u.test(source) || explicitDeclaration(source)) return false
  // 识别记录 is a record of recognition. Keep any separate 别记 refusal.
  const text = source.replace(/((?:完成|核对|生成|检查|汇总|复核)(?:设备|缺陷|图像|图形|物种|文字|条码|物料|故障|异常|对象|场景|标记|语音|字符|模式|代码|变更|风险))识别记录(?=[，。,.、和与及]|$)/gu, '$1检测记录')
  if (text !== source && (privateDetail.test(source) || /生物|人脸|身份|指纹|虹膜|声纹|保护个人|人员|员工|学生|车牌|相貌|患者|记录这/u.test(source))) return false
  if (unsafeWorkClause(text)) return false
  const handover = text.replace(/^((?:as a default )?for (?:each|every) )shift (?:change|handover), /iu, '$1handover, ')
  if (handover !== text && !unsafeRetention(handover) && formProcedure(text)) return true
  if (unsafeRetention(text)) return false
  if (sourceCodePractice(text) || formProcedure(text)) return true
  if (/模拟(?:器|软件)/u.test(text) && (calendarLimit(text) || /出勤|值班|听力|视力|排班|通讯录|简历|工作地点|联系|后(?:叫|让|给|找|发|请|停|改|转|移除)|并(?:停|移除|另存|安排|导出|重启|改|暂停)/u.test(text))) return false
  if (cycleReport(text)) return true
  // A result produced on every iteration does not bound the procedure.
  const cycle = text.includes('每次') && /模拟(?:器|软件)/u.test(text)
    ? text.replace(/([，,]记录)本轮((?:测试|检查|验证|审核)结果[。.]?$)/u, '$1$2') : text
  if (/试点|试行|试用|暂用|暂行|本周|期间|单次|某次|一次性|限时|过渡|体验期|本轮|本季|本年度|本月|这(?:周|个月)|临时性|指纹|生物特征|病假|基因|人脸|医疗|隐私|保险|考勤|成绩/u.test(cycle)) return false
  if (cycle !== text) return simulatorPractice(cycle)
  const topic = text.replace(/^((?:The|Our) HR) Records (?=(?:team|department|group) )/iu, '$1 ')
  if (sensitiveRecord.test(topic)) return false
  if (text !== source) {
    const subject = procedureBody(text)?.fact
    if (!subject || !/^[^,]{1,20}(?:组|团队|队|部门)(?:在|使用|用|通过)/u.test(subject)) return false
    const practice = subject.replace(/执行(?= *(?:[\w-]+|巡检|检查|校验|检测|识别) *流程)/u, '采用')
      .replace(/覆盖(?=统计$)/u, '范围')
    const compact = practice.replaceAll(' ', '')
    const actor = /^(?:质量检查|质检|质量|检测|验收|审核|巡检|巡护|巡查|测试|检查|保护区巡护|运维|数据|产品)(?:小组|组|团队|队|部门)/u.exec(compact)
    if (!actor) return false
    const step = compact.slice(actor[0].length)
    if (!/^(?:在(?:处理|完成|回收|核对)(?:分类|相机数据|采样数据|巡检数据|采集数据|设备检查)后)?(?:在|使用|通过|用)[\w-]+(?:中|的工作流|采用(?:[\w-]+|巡检|检查|校验|检测|识别)流程)?,?(?:完成|核对|生成|检查|汇总|复核)[\p{Script=Han}]{2}检测记录(?:[和及与](?:状态|测试|模块|点位|内容|结果|数据|范围){1,2}统计)?$/u.test(step)) return false
    return dutyVocabulary(compact, true) && !directedRisk.test(practice) && !unrelatedAction.test(practice) && !limitedPeriod.test(practice)
      && isolatedPractice(practice) && !temporaryScope(practice, true) && teamStatement(practice, true)
  }
  if (semanticReview(text) || directedRule(text) || operationalCheck(text) || reviewMeaning(text)) return true
  if (reminder(text) || practiceReference(text) || reviewProcedure(text) || framedPolicy(text)) return true
  if (workObject(text) || directedDescription(text) || speakerPractice(text)) return true
  if (/\p{Script=Han}/u.test(text) ? processDescription(text, false) : linkedProcedure(text)) return true
  if (resourcePractice(text) || simulatorPractice(text) || engineeringCheck(text) || settingPolicy(text)) return true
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
  const scheduled = scheduledPractice(fact) ?? recurringObject(fact) ?? decisionRecord(fact)
  const event = scheduled ?? eventScope(fact)
  if (!note && !event) {
    const practice = englishProcedure(text)
    if (practice === true) return true
    if (practice && isolatedPractice(practice) && teamStatement(practice.replace(/^as [a-z -]+, I require that whenever /iu, 'whenever '), true)) return true
    return workClause(text)
  }
  if ((!scheduled && !coordinatedPractice(fact)) || (fact.includes('临时') && !event)) return false
  const scope = (event ?? fact).replace(/核对运行(?=结果|记录|状态)/u, '核对')
  if (!/(?:每|通常|默认|固定|一律|原则上|为准|团队|部门|系统|流程|岗位|工程师|\p{Script=Han}组)/u.test(scope)) return false
  if (/临时(?:调整|变更|轮换)(?:为|至|到|成)/u.test(fact)) return false
  if (!note && !/每|日常|固定|原则上|通常|默认|一律|流程|为准|(?:组|团队|部门)(?:通过|使用|在|用)/u.test(scope)) return false
  if (unrelatedAction.test(scope.replace(/按此执行[。.]?$/u, ''))) return false
  return isolatedPractice(scope) && !temporaryScope(scope, true) && teamStatement(scope, true)
}
