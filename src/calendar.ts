/** Calendar arithmetic for explicit dates in the quotes shown to the reader. */
const temporal = /相隔|间隔|几天|多少天|更早|更晚|先后|顺序|哪天|谁先|哪(?:个|项|次|一方|位)\p{Script=Han}{0,8}先|\b(?:how many days|days? (?:elapsed|between|apart)|earlier|later|first|before|after)\b/iu
const fullDate = /(?<![A-Za-z0-9_])(\d{4})(?:-(\d{2})-(\d{2})(?![A-Za-z0-9_])|年(\d{1,2})月(\d{1,2})日)/gu

/** Compute elapsed UTC days and reorder only when every visible quote has one unambiguous date. */
export function calendarLayout(task: string, quotes: string[]) {
  if (!temporal.test(task)) return
  const dates = new Map<string, number>()
  const days: { index: number; ms: number }[] = []
  for (const [index, quote] of quotes.entries()) {
    const found = new Set<number>()
    for (const [, year, m, d, month, day] of quote.matchAll(fullDate)) {
      const iso = `${year}-${m ?? month!.padStart(2, '0')}-${d ?? day!.padStart(2, '0')}`
      const ms = Date.parse(iso)
      if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== iso) return
      dates.set(iso, ms)
      found.add(ms)
    }
    if (found.size === 1) days.push({ index, ms: [...found][0]! })
  }
  if (dates.size < 2) return
  const ordered = [...dates].sort((a, b) => a[1] - b[1])
  const origin = ordered[0]![1]
  const offsets = Object.fromEntries(ordered.map(([date, ms]) => [date, (ms - origin) / 86_400_000]))
  const order = days.length === quotes.length ? days.sort((a, b) => a.ms - b.ms).map(d => d.index) : undefined
  const hint = 'Match events in quotes before comparing calendar day offsets ' + JSON.stringify(offsets)
  return { hint, order }
}
