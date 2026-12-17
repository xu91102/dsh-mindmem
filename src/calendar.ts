/** Calendar arithmetic for explicit dates in the quotes shown to the reader. */
const fullDate = /(?<![A-Za-z0-9_])(\d{4})(?:-(\d{2})-(\d{2})(?![A-Za-z0-9_])|年(\d{1,2})月(\d{1,2})日)/gu

/** The selector, rather than a match against the user's wording, requests date arithmetic. */
export type CalendarOperation = 'order' | 'days' | 'date' | 'interval'

/** Reject normalized impossible dates before taking a UTC day difference. */
export function utcDay(iso: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(iso)) return
  const ms = Date.parse(iso)
  if (Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === iso) return ms / 86_400_000
}

/** Reorder only when every visible quote has one unambiguous date. */
export function calendarLayout(intent: CalendarOperation, quotes: string[]) {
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
