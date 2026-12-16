/** An unqualified request to take notes may be a task. Require a delimiter or a memory destination. */
const openings = [
  /^(?:请|麻烦|希望|需要)?(?:你|您)?(?:帮我|替我)?(?:长期|永久)?记住(?:这条(?:约定|规则|偏好)|这件事|这一点|以下内容)?[，,:：\s]+/u,
  /^(?:请|麻烦)?(?:帮我|替我)?(?:长期|永久)?记住/u,
  /^(?:请|麻烦)?(?:你|您)?(?:帮我|替我)?(?:记下来|记下|记一下)[，,:：]\s*/u,
  /^(?:请)?把(?:这条(?:约定|规则|偏好)|以下内容)(?:写进|写入|存入)(?:项目|长期)?记忆[：:，,]\s*/u,
  /^(?:please |i(?:['’]d like| would like| want) you to )?(?:remember|keep in mind)(?: that)?(?:\s*[:,]\s*|\s+)/iu,
  /^(?:please )?(?:save|store) this (?:in|to) (?:project |long-term )?memory:\s*/iu,
]
const closing = /[,，]\s*(?:(?:请|麻烦)?(?:帮我)?记住(?:这条(?:约定|规则|偏好)|这一点|这件事)|(?:please )?remember (?:this|that))[。.！!]?$/iu

/** Keep the literal first sentence for source verification. An empty quote blocks an ambiguous request. */
export function explicitDeclaration(task: string) {
  const start = openings.find(pattern => pattern.test(task))
  const end = start ? undefined : closing.exec(task)
  if (!start && !end) return
  const text = start ? task.replace(start, '') : task.slice(0, end!.index)
  const boundary = /[。！？\n]|[.!?](?=\s|$)/u.exec(text)
  const needsDecision = !!start && /记下|记一下|keep in mind/iu.test(task.slice(0, task.length - text.length))
  const quote = text.slice(0, boundary?.index).trim()
  const tail = boundary ? text.slice(boundary.index + 1).trim() : ''
  if (!quote || (end && tail) || /[?？]/u.test(boundary?.[0] ?? '')
    || /^(?:了(?:吗|么)?|这(?:个|件事|句话|一点|条(?:约定|规则|偏好)?)|this|that|it|nothing)$/iu.test(quote)
    || /[吗么呢]$|^(?:我|我们|你|你们|项目|本项目)?(?:在哪里|在哪|哪里|怎么|如何|是否|为什么)|^(?:请|麻烦)?(?:帮我|替我|把这个|将这个)|^(?:(?:please )?(?:send|show|find|tell) me|the (?:last|previous) (?:thing|message|request)|what I (?:said|told))\b/iu.test(quote)) {
    return { quote: '', tail: '', needsDecision: false }
  }
  return { quote, tail, needsDecision }
}
