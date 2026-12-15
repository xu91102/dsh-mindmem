/** Decide which user statements are eligible for the existing selector. */
import { explicitDeclaration } from './declaration.ts'
import type { Config } from './index.ts'
import { ambiguousRetention, declinesMemory, skipTeamWrite, teamStatement, temporaryScope } from './statements.ts'
import { excludesReview, requestedCycle, reviewablePractice, reviewIntent } from './workflow.ts'

/** Only standalone, first-person statements qualify for the additional write path. */
function projectStatement(task: string) {
  if (!/^[\p{L}\p{N}_ -]+[。.]?$/u.test(task)) return false
  if (/不|别|请|勿|禁|无需|忘|记忆|保留|保存|但是|今天|暂时|当前|可能|假设|如果/u.test(task)) return false
  if (/\b(?:and|but|please|not|no|forget|memory|save|store|retain|today|currently|temporarily|maybe|might|if|could|would)\b/iu.test(task)) return false
  return /^(?:our|my team)\s+(?:[\p{L}\p{N}_-]+\s+){0,5}(?:is|uses?|runs?|tracks?|maintains?|owns?|relies on)\s+\S/iu.test(task)
    || /^(?:我们?负责(?:维护|开发|管理)|我们(?:的)?[\p{L}\p{N}_-]{1,16}(?:叫|是|使用|采用|基于|由|部署在))\S/u.test(task.replaceAll(' ', ''))
}

const acknowledgements = [
  /^(?:仅|只)需?(?:答|回复|回)\s*(?:收到|已收到|好的|ok)(?:[，,]\s*不要?(?:调用|使用)(?:任何)?工具)?[。.!！]?$/iu,
  /^(?:only|just) (?:say|reply(?: with)?) (?:ok|noted|acknowledged|received)[.!]?$/iu,
]

/** The caller checks user provenance, input size, credentials, opt-outs and private records first. */
export function writeIntent(task: string, config: Pick<Config, 'workflowStatements' | 'teamStatements' | 'projectStatements'>) {
  const statement = explicitDeclaration(task)
  // Acknowledgement instructions can be temporary independently of the declaration.
  const tail = statement?.tail
    .replace(/^(?:(?:仅|只限)?(?:这次|本次)[，,\s]*|(?:this time(?: only)?|just this once|for this (?:request|turn) only)[,\s]+)/iu, '')
  const confirmOnly = tail && acknowledgements.some(pattern => pattern.test(tail))
  const scope = confirmOnly ? statement?.quote ?? task : task
  const blocked = config.workflowStatements && excludesReview(task)
  const skipWrite = statement
    ? !statement.quote || skipTeamWrite(task, scope, config.workflowStatements, true)
      || skipTeamWrite(statement.quote, statement.quote, config.workflowStatements, true)
    : config.teamStatements ? skipTeamWrite(task, scope, config.workflowStatements) : declinesMemory(task) || ambiguousRetention(task)
  const temporary = temporaryScope(scope, config.workflowStatements, !!statement)
  const durable = (statement && !statement.needsDecision) || /以后|今后|一直|长期|永久|默认|记住|我偏好|我习惯|习惯是|约定为|优先|教训|务必|每次|必须|总是|时(?:先|要|应|单独)|本项目(?:使用|采用|基于)/u.test(task)
    || /\b(always|never|remember|prefer|default|from now on|every time|we use)\b/iu.test(task)
  const team = !!(config.teamStatements && !skipWrite && !temporary && teamStatement(task, config.workflowStatements))
  const admitted = !blocked && !skipWrite && !temporary && (!!statement || durable || (config.projectStatements === true
    && (config.teamStatements ? team : projectStatement(task))))
  const review = !blocked && !admitted && !!config.workflowStatements && !statement
    && (reviewIntent(task) || reviewablePractice(task))
  const mayWrite = admitted || review
  const whole = review || team || !!(config.workflowStatements && (statement?.needsDecision || (admitted && !statement && requestedCycle(task))))
  return { statement, confirmOnly, durable, review, mayWrite, whole }
}
