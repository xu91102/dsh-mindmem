/** Calendar arithmetic for explicit dates in the quotes shown to the reader. */
const fullDate = /(?<![A-Za-z0-9_])(\d{4})(?:-(\d{2})-(\d{2})(?![A-Za-z0-9_])|年(\d{1,2})月(\d{1,2})日)/gu

/** Distinguish elapsed days, absolute date lookups and event ordering in either language. */
export function calendarIntent(task: string) {
  if (/几天|多少天|\b(?:how many days|days? (?:elapsed|between|apart))\b/iu.test(task)) return 'days'
  if (/哪天|哪一天|几月几日|什么时候|\b(?:when|(?:what|which) (?:day|date))\b/iu.test(task)) return 'date'
  if (/(?:更|最|较)[早晚]|先后|顺序|(?:谁|哪[个项次位]|哪一方)\p{Script=Han}{0,8}(?:先|最后)|\b(?:earlier|later|earliest|latest|first|last|before|after)\b(?!\s+name\b)/iu.test(task)) return 'order'
  if (/相隔|间隔/u.test(task)) return 'interval'
}

/** Reject normalized impossible dates before taking a UTC day difference. */
export function utcDay(iso: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(iso)) return
  const ms = Date.parse(iso)
  if (Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === iso) return ms / 86_400_000
}

/** Reorder only when every visible quote has one unambiguous date. */
export function calendarLayout(task: string, quotes: string[]) {
  const intent = calendarIntent(task)
  if (!intent) return
  const dates = new Map<string, number>()
  const days: { index: number; day: number }[] = []
  for (const [index, quote] of quotes.entries()) {
    const found = new Set<number>()
    for (const [, year, m, d, month, date] of quote.matchAll(fullDate)) {
      const iso = `${year}-${m ?? month!.padStart(2, '0')}-${d ?? date!.padStart(2, '0')}`
      const day = utcDay(iso)
      if (day === undefined) return
      dates.set(iso, day)
      found.add(day)
    }
    if (found.size === 1) days.push({ index, day: [...found][0]! })
  }
  if (dates.size < 2) return
  const ordered = [...dates].sort((a, b) => a[1] - b[1])
  const origin = ordered[0]![1]
  const offsets = Object.fromEntries(ordered.map(([date, day]) => [date, day - origin]))
  const order = days.length === quotes.length ? days.sort((a, b) => a.day - b.day).map(d => d.index) : undefined
  const rule = intent === 'order' ? 'Compare matching events by day (smaller is earlier, equal days tie). '
    : 'Match events in quotes before comparing calendar day offsets '
  return { hint: rule + JSON.stringify(offsets), order }
}
