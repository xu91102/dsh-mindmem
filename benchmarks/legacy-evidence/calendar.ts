/** Distinguish elapsed days, absolute date lookups and event ordering in either language. */
export function calendarIntent(task: string) {
  if (/几天|多少天|\b(?:how many days|days? (?:elapsed|between|apart))\b/iu.test(task)) return 'days'
  if (/哪天|哪一天|几月几日|什么时候|\b(?:when|(?:what|which) (?:day|date))\b/iu.test(task)) return 'date'
  if (/(?:更|最|较)[早晚]|先后|顺序|(?:谁|哪[个项次位]|哪一方)\p{Script=Han}{0,8}(?:先|最后)|\b(?:earlier|later|earliest|latest|first|last|before|after)\b(?!\s+name\b)/iu.test(task)) return 'order'
  if (/相隔|间隔/u.test(task)) return 'interval'
}
