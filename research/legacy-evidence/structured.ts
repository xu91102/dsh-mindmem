/** Fast read over verified originals with explicit subjects. Ambiguous inputs request semantic fallback. */
import { stemmer } from 'stemmer'
import { calendarIntent } from './calendar.ts'

type Note = { quote: string }
const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const stop = new Set(('a an the of for in from to on at by this that is were as with who whom what where when which their ' +
  'it and or if how many why are he she his her its these those do does did was first other after before has have had ' +
  'between now about old where more both also known name called same would could can be been there than into since').split(' '))

function words(text: string) {
  return new Set(normalize(text).split(' ').filter(word => word.length > 1 && !stop.has(word))
    .map(word => /^[a-z]{4,32}$/u.test(word) ? stemmer(word) : word))
}

function mentions(text: string, name: string) {
  return /^\p{Script=Han}+$/u.test(name) ? text.includes(name) : (' ' + text + ' ').includes(' ' + name + ' ')
}

function names(text: string) {
  const tokens = text.match(/(?<![A-Za-z0-9])[A-Z][a-zA-Z0-9-]{2,47}(?![a-zA-Z0-9])/gu) ?? []
  return new Set(tokens.map(normalize).filter(token => !stop.has(token)))
}

/** Match event vocabulary, including English compounds and unsegmented Chinese phrases. */
function topics(text: string) {
  const result = words(text)
  for (const word of normalize(text).split(' ')) {
    const compound = /^([a-z]{4,})(?:off|up|out)$/u.exec(word)
    if (compound) result.add(stemmer(compound[1]!))
    for (const match of word.matchAll(/(?=(\p{Script=Han}{2}))/gu)) result.add(match[1]!)
  }
  return result
}

// The date of an event may be recorded separately and without digits.
function timeReference(text: string) {
  return /\p{N}|日期|时间|(?:星期|礼拜|周)[一二三四五六日天]|[前昨今明后]天|[上下本](?:周|个月|月|季度)|[去今明]年|[一二三四五六七八九十]+月/u.test(text)
    || /\b(?:date|time|yesterday|today|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:last|next|this|previous) (?:week|month|quarter|year)|january|february|march|april|may|june|july|august|september|october|november|december)\b/iu.test(text)
}

function related<T extends Note>(entries: T[], task: string, limit: number, compare: boolean) {
  const byName = new Map<string, T[]>()
  for (const item of entries) {
    for (const name of names(item.quote)) {
      if (!byName.has(name)) byName.set(name, [])
      byName.get(name)!.push(item)
    }
  }
  const hits = new Set<T>()
  const anchors = [...names(task)].filter(name => byName.has(name))
  if (!anchors.length) return
  for (const name of anchors) {
    const notes = byName.get(name)!
    if (notes.length > limit) return
    for (const item of notes) hits.add(item)
    if (notes.length === 1) {
      // An old location may be an indirect reference to an entity whose name persists.
      const bridges = [...names(notes[0]!.quote)].filter(key => byName.get(key)!.length > 1)
      if (bridges.length !== 1) return
      for (const row of byName.get(bridges[0]!)!) hits.add(row)
    }
  }
  if (hits.size > limit || hits.size < 2 || hits.size >= entries.length) return
  const focus = topics(task)
  for (const name of anchors) for (const word of words(name)) focus.delete(word)
  const matched = [...hits].filter(row => [...topics(row.quote)].some(word => focus.has(word)))
  // A comparison of the same event needs only one unambiguous observation per subject.
  // Keep the broader history when the descriptions differ or there are conflicting reports.
  if (compare && anchors.length === 2 && matched.length === 2 && calendarIntent(task) === 'order') {
    const events = new Map<string, string>()
    for (const row of matched) {
      const owners = anchors.filter(name => byName.get(name)!.includes(row))
      if (owners.length !== 1) break
      const name = owners[0]!
      events.set(name, normalize(row.quote).replace(name, '').trim())
    }
    if (events.size === 2 && new Set(events.values()).size === 1) {
      // A date or correction can be in a separate note, even if the event itself has identical wording.
      const supplemental = [...hits].some(row => !matched.includes(row)
        && (timeReference(row.quote) || /更正|纠正|修正|作废|无效|撤销|取消|撤回|推迟|延期|\b(?:correction|corrected|invalid(?:ated)?|superseded|cancell?ed|retracted|delayed|rescheduled)\b/iu.test(row.quote)))
      if (!supplemental) return matched
    }
  }
  // Preserve at least two records per subject, including the original that introduced a bridge.
  if (matched.length >= 2 && anchors.every(name => {
    const related = byName.get(name)!
    return related.filter(note => matched.includes(note)).length >= Math.min(2, related.length)
  })) return matched
  return [...hits]
}

/** Prefer explicit subject links and the first description of a subject over isolated mentions. */
export function structuredRead<T extends Note>(entries: T[], task: string, limit: number): T[] | undefined {
  return read(entries, task, limit, 'structured')
}

/** Keep intact records about the requested subjects and their references. */
export function focusedRead<T extends Note>(entries: T[], task: string, limit: number): T[] | undefined {
  return read(entries, task, limit, 'focused')
}

/** Prefer intact originals that add query terms or point to a strongly matching subject. */
export function efficientRead<T extends Note>(entries: T[], task: string, limit: number): T[] | undefined {
  return read(entries, task, limit, 'efficient')
}

/** Prefer complementary sources and disambiguate parallel observations for comparison questions. */
export function contextualRead<T extends Note>(entries: T[], task: string, limit: number): T[] | undefined {
  return read(entries, task, limit, 'contextual')
}

function read<T extends Note>(entries: T[], task: string, limit: number, mode: 'structured' | 'focused' | 'efficient' | 'contextual'): T[] | undefined {
  const focused = mode !== 'structured'
  if (!entries.length || entries.length > 256 || limit < 2) return
  const labels = new Map<string, { name: string; count: number }>()
  const rows = entries.map((item, index) => {
    const parts = /^([^:：\n]{2,96})[:：]\s*(\S.*)$/u.exec(item.quote)
    const title = parts?.[1] ?? ''
    const label = normalize(title)
    // Parenthetical qualifiers identify distinct subjects. Only use the short form to discover links.
    const subject = labels.get(label) ?? { name: normalize(title.replace(/\s*\([^)]*\)$/u, '')) || label, count: 0 }
    if (label) labels.set(label, subject)
    return { item, index, label, position: subject.count++, body: normalize(parts?.[2] ?? item.quote), score: 0 }
  })
  if (!labels.size) return related(entries, task, limit, mode === 'contextual')
  if (labels.size < 2 || labels.size > 48 || rows.some(row => !row.label)) return
  const query = normalize(task)
  const terms = words(task)
  const documentFrequency = new Map<string, number>()
  const overlap = rows.map(({ item }) => {
    const tokens = [...words(item.quote)].filter(t => terms.has(t))
    for (const token of tokens) documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1)
    return tokens
  })
  const roots = new Set<string>()
  const aliases = new Map<string, number>()
  for (const [label, { name }] of labels) {
    aliases.set(name, (aliases.get(name) ?? 0) + 1)
    if (!stop.has(name) && mentions(query, name)) roots.add(label)
  }
  if (!roots.size && documentFrequency.size < 2) return
  const subjects = new Map<string, number>()
  for (const row of rows) {
    const score = overlap[row.index]!.reduce((v, word) =>
      v + Math.log((entries.length + 1) / (documentFrequency.get(word)! + 0.5)), 0)
    const normalized = score / (1 + row.body.length / 800)
    row.score = focused ? score : normalized
    subjects.set(row.label, Math.max(normalized, subjects.get(row.label) ?? 0))
  }
  if (focused) {
    // Each reference supports its destination more strongly than its source. Propagate only
    // direct matches once, so cycles and repeated mentions cannot amplify the score.
    for (const label of roots) subjects.set(label, subjects.get(label)! + 7)
    const peer = new Map<string, number>()
    const bridges = new Map<number, number>()
    for (const row of rows) {
      for (const [label, { name }] of labels) {
        if (label === row.label || name.length < 3 || stop.has(name) || aliases.get(name)! > 1) continue
        if (!mentions(row.body, name)) continue
        peer.set(label, Math.max(peer.get(label) ?? 0, 0.8 * subjects.get(row.label)!))
        peer.set(row.label, Math.max(peer.get(row.label) ?? 0, 0.2 * subjects.get(label)!))
        bridges.set(row.index, Math.max(bridges.get(row.index) ?? 0, subjects.get(label)!))
      }
    }
    for (const [label, score] of subjects) subjects.set(label, Math.min(12, score + (peer.get(label) ?? 0)))
    // Use the weaker side of a possible pair as a cutoff. A single very strong match should
    // not suppress evidence for the other subject or let one long article dominate.
    const second = [...subjects.values()].sort((a, b) => b - a)[1]!
    const anchor = Math.min(11, second)
    const cutoff = anchor - 4
    if (mode === 'efficient' || mode === 'contextual') {
      // Discount weaker subjects only if stronger ones already cover every term they match.
      const covered = new Set(rows.flatMap(row => subjects.get(row.label)! >= anchor ? overlap[row.index]! : []))
      const additional = new Set(rows.filter(row => overlap[row.index]!.some(word => !covered.has(word))).map(row => row.label))
      for (const row of rows) {
        if (!additional.has(row.label)) row.score -= Math.max(0, anchor - subjects.get(row.label)!)
        // Credit a handoff to a relevant destination. A longer quote must supply more evidence.
        row.score += 0.2 * (bridges.get(row.index) ?? 0) - Math.log(Math.max(1, Buffer.byteLength(row.item.quote) / 120))
      }
    }
    for (const row of rows) {
      // Follow-up notes that address the query directly can be more useful than introductions.
      // A repeated title alone does not count as a body match.
      const direct = mode === 'contextual' && row.position > 0 && overlap[row.index]!.length > 0
        && [...words(row.body)].some(word => terms.has(word))
      const penalty = direct ? 2 : 4
      row.score += subjects.get(row.label)! + (bridges.has(row.index) ? 4 : 0)
        + (row.position ? -penalty * Math.log1p(row.position) : 1)
    }
    return rows.filter(row => subjects.get(row.label)! > 0 && row.score > cutoff)
      .sort((a, b) => b.score - a.score).slice(0, Math.min(19, limit)).map(row => row.item)
  }
  if (!roots.size) {
    const best = [...subjects.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2)
    for (const [label, score] of best) if (score > 0) roots.add(label)
  }
  const links = new Set<string>()
  for (const row of rows) {
    const source = roots.has(row.label)
    for (const [label, { name }] of labels) {
      if (label === row.label || name.length < 3 || stop.has(name) || aliases.get(name)! > 1) continue
      if (!(source || roots.has(label)) || !mentions(row.body, name)) continue
      links.add(source ? label : row.label)
      row.score += 5
      break
    }
  }
  for (const row of rows) {
    const priority = roots.has(row.label) || links.has(row.label)
    row.score += (priority ? 2 : 0) + 0.2 * subjects.get(row.label)!
    // A long article should not crowd out introductions from other linked subjects.
    row.score += (priority ? 1 : 0.5) / (row.position + 1) - Math.log1p(row.position)
    if (!row.position) row.score += priority ? 7 : 1
  }
  rows.sort((a, b) => b.score - a.score)
  return rows.slice(0, Math.min(19, limit)).map(row => row.item)
}
