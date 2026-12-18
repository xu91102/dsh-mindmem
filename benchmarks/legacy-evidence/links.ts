/** Distinct, whole project identifiers. Ordinary numbers and common acronyms do not connect records. */
function references(text: string) {
  const tokens = text.normalize('NFKC').match(/[a-zA-Z0-9]+(?:[-_][a-zA-Z0-9]+)*/gu) ?? []
  return new Set(tokens.filter(id => id.length >= 4 && id.length <= 48 && /[a-z]/iu.test(id) && /[0-9]/u.test(id))
    .map(id => id.toUpperCase()))
}

/** Follow up to three references inside the verified pool. Preserve at least half the semantic shortlist. */
export function linkedEvidence<T extends { quote: string }>(task: string, ranked: T[], limit: number) {
  const keys = references(task)
  const budget = Math.floor(limit / 2)
  if (!keys.size || !budget || ranked.length <= limit) return ranked.slice(0, limit)
  const index = new Map<string, T[]>()
  const tokens = ranked.map(row => references(row.quote))
  for (const [i, row] of ranked.entries()) {
    for (const key of tokens[i]!) {
      const rows = index.get(key) ?? []
      rows.push(row)
      index.set(key, rows)
    }
  }
  const selected = new Set<T>()
  for (let depth = 0; depth < 3 && keys.size && selected.size < budget; depth++) {
    const neighbors = new Set<T>()
    for (const key of keys) {
      const matches = index.get(key)
      if (matches && matches.length <= budget) for (const row of matches) neighbors.add(row)
      index.delete(key)
    }
    keys.clear()
    for (const [i, row] of ranked.entries()) {
      if (!neighbors.has(row) || selected.has(row)) continue
      selected.add(row)
      if (selected.size === budget) break
      for (const key of tokens[i]!) if (index.has(key)) keys.add(key)
    }
  }
  for (const row of ranked) {
    if (selected.size === limit) break
    selected.add(row)
  }
  return [...selected]
}
