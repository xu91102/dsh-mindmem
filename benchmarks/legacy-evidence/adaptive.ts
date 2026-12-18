/** Detect named subjects in verified notes such as "Operations: reports go to Finance". */
function normalize(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function mentions(text: string, label: string) {
  return /^\p{Script=Han}+$/u.test(label) ? text.includes(label) : (' ' + text + ' ').includes(' ' + label + ' ')
}

/** Promote the source of a handoff and the named destination. Only verified originals can be returned. */
export function adaptiveRead<T extends { quote: string }>(task: string, ranked: T[], limit: number, originals = ranked): T[] {
  const query = normalize(task)
  const labels = new Set<string>()
  const notes = ranked.map((item, i) => {
    const parts = /^([^:：\n]{2,96})[:：]\s*(\S.*)$/u.exec(item.quote)
    const label = parts && normalize(parts[1]!.replace(/\s*\([^)]*\)$/u, ''))
    if (label && label.length >= 2 && labels.size < 128) labels.add(label)
    return { item, i, label, body: parts ? normalize(parts[2]!) : '', weight: 0 }
  })
  const revision = /\b(?:now|latest|originally|previously|updated|formerly|current|currently|moved|changed|previous)\b|变更|当前|现在|最初|目前|以前|更新|最新|原来/u.test(query)
  const temporal = /\b(?:when|date|before|after|since|last|first|earlier|between|changed|previous|current|how many|how long)\b|日期|多久|几天|之前|之后|最早|当前|变更|哪天|多少/u.test(query)
  const roots = new Set([...labels].filter(name => mentions(query, name)))
  const named = roots.size > 0
  if (labels.size > 1) {
    // When the query omits the subject, start from the strongest local matches.
    if (!roots.size) for (const note of notes.slice(0, 2)) if (note.label) roots.add(note.label)
    const targets = new Set<string>()
    for (const note of notes) {
      if (!note.label) continue
      const origin = roots.has(note.label)
      if (origin) note.weight += 0.34
      for (const name of labels) {
        if (name === note.label || !(origin || roots.has(name)) || !mentions(note.body, name)) continue
        note.weight += 0.85
        targets.add(origin ? name : note.label)
        break
      }
    }
    const order = new Map(originals.map((item, i) => [item, i]))
    const leading = new Map<string, number>()
    for (const { label, item } of notes) {
      if (label) leading.set(label, Math.min(leading.get(label) ?? Infinity, order.get(item)!))
    }
    const first = new Set<string>()
    for (const note of notes) {
      if (!note.label) continue
      // Keep the opening description even when a later mention has higher similarity.
      if (leading.get(note.label) === order.get(note.item)) {
        note.weight += roots.has(note.label) || targets.has(note.label) ? 0.9 : 0.2
      }
      if (targets.has(note.label)) note.weight += 0.4
      if ((roots.has(note.label) || targets.has(note.label)) && !first.has(note.label)) {
        note.weight += 1
        first.add(note.label)
      }
    }
    notes.sort((a, b) => b.weight + 4 / (4 + b.i) - (a.weight + 4 / (4 + a.i)))
  }
  const width = roots.size || revision ? 18 : temporal ? 10 : 6
  // A tighter caller limit can split a handoff. Reserve a direct pair before filling spare slots.
  if (named && limit > 0 && limit < width) {
    const origin = notes.find(n => n.label && roots.has(n.label)
      && [...labels].some(name => !roots.has(name) && mentions(n.body, name)))
    const destination = origin && notes.find(n => n.label && !roots.has(n.label) && mentions(origin.body, n.label))
    if (origin && destination) {
      const pair = [origin, destination, ...notes.filter(n => n !== origin && n !== destination)]
      return pair.slice(0, limit).map(n => n.item)
    }
  }
  return notes.slice(0, Math.min(limit, width)).map(note => note.item)
}
