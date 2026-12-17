/** Shared lexical and linked ranking, independent of the host and its storage. */
import { hash } from 'node:crypto'

const segmenter = new Intl.Segmenter('zh', { granularity: 'word' })

function words(text: string) {
  const unique = new Set<string>()
  for (const part of segmenter.segment(text.normalize('NFKC').toLowerCase())) {
    if (part.isWordLike) unique.add(part.segment)
  }
  return unique
}

type RecordText = { key: string; cue: string; vector?: number[] }
/** A retrieved quote with its local session identity. */
export type Episode = RecordText & { session: string; quote: string }

/** Normalized terms for lexical ranking and local project reads. */
export function terms(text: string, stemmer: (token: string) => string) {
  return new Set([...words(text)].map(token => {
    const bare = token.replace(/['’]s$/u, '')
    return /^[a-z]{4,32}$/u.test(bare) ? stemmer(bare) : bare
  }))
}

const common = (stemmer: (token: string) => string) => terms('what did does when where why which who how would could should is are was were have has do the a an to of for in and on', stemmer)

const MAX_RANK_CACHE = 8

/** Bounded owner-local LRU index cache. Entries, quotes and vectors stay with the current caller. */
export interface RankCache {
  search?: Map<string, ReturnType<typeof scores>>
  linked?: Map<string, { stemmer: (token: string) => string; data: ReturnType<typeof linkedIndex> }>
}

function lruGet<V>(map: Map<string, V> | undefined, key: string): V | undefined {
  const hit = map?.get(key)
  if (!hit) return undefined
  map!.delete(key)
  map!.set(key, hit)
  return hit
}

function lruSet<V>(map: Map<string, V>, key: string, value: V) {
  map.delete(key)
  map.set(key, value)
  if (map.size > MAX_RANK_CACHE) {
    const oldest = map.keys().next().value
    if (oldest !== undefined) map.delete(oldest)
  }
}

/** Conservative zero-dependency English inflectional stemmer for lowercase ASCII words. */
export function stemEnglish(token: string): string {
  if (!/^[a-z]{4,32}$/u.test(token) || token === 'series' || token === 'species') return token
  if (token.endsWith('ies') && token.length >= 5) {
    return token.slice(0, -3) + 'y'
  }
  if (token.endsWith('ied') && token.length >= 5) {
    return token.slice(0, -3) + 'y'
  }
  if (/(?:sses|shes|ches|xes|zes)$/u.test(token) && token.length >= 5) {
    return token.slice(0, -2)
  }
  if (token.endsWith('s') && !/(?:ss|us|is)$/u.test(token)) {
    return token.slice(0, -1)
  }
  const undouble = (stem: string) =>
    stem.length >= 4 && /([bdfglmnprtz])\1$/u.test(stem) ? stem.slice(0, -1) : stem
  if (token.endsWith('ing')) {
    const stem = token.slice(0, -3)
    if (stem.length >= 3 && /[aeiouy]/u.test(stem)) return undouble(stem)
  }
  if (token.endsWith('ed') && !token.endsWith('eed')) {
    const stem = token.slice(0, -2)
    if (stem.length >= 3 && /[aeiouy]/u.test(stem)) return undouble(stem)
  }
  return token
}

function scores(tokens: Set<string>[]) {
  const postings = new Map<string, number[]>()
  for (const [i, row] of tokens.entries()) {
    for (const word of row) {
      const rows = postings.get(word)
      if (rows) rows.push(i)
      else postings.set(word, [i])
    }
  }
  function direct<T extends RecordText>(entries: T[], query: Set<string>, vector: number[] | undefined, limit: number) {
    const hits = new Map<number, number>()
    let total = 0
    for (const word of query) {
      const rows = postings.get(word) ?? []
      const weight = Math.log((entries.length + 1) / (rows.length + 0.5))
      total += weight
      for (const i of rows) hits.set(i, (hits.get(i) ?? 0) + weight)
    }
    const score = (item: T, i: number) => {
      const overlap = total ? (hits.get(i) ?? 0) / total : 0
      const cosine = vector && item.vector ? item.vector.reduce((sum, n, j) => sum + n * vector[j]!, 0) : 0
      return { item, i, overlap, score: cosine + (1 - cosine) * overlap }
    }
    // Every vector can score. Lexical misses tie at zero, so only the first limit can fill a shortlist.
    if (vector || entries.length <= limit) return entries.map(score).sort((a, b) => b.score - a.score)
    for (let i = 0; i < limit; ++i) if (!hits.has(i)) hits.set(i, 0)
    return Array.from(hits.keys(), i => score(entries[i]!, i)).sort((a, b) => b.score - a.score || a.i - b.i)
  }
  return { direct, postings }
}

/**
 * Index visible keys and cues for direct search. Input order breaks ties.
 * @param entries - Scope-checked records, newest first.
 * @param cache - Optional owner-local index of ordered keys and cues.
 * @returns Ranker for the supplied records only.
 */
export function prepareSearch<T extends RecordText>(entries: T[], cache?: RankCache) {
  const digest = cache && hash('sha256', JSON.stringify(entries.map(item => [item.key, item.cue])))
  const cached = digest ? lruGet(cache.search, digest) : undefined
  const data = cached ?? scores(entries.map(item => words(item.key + ' ' + item.cue)))
  if (cache && digest && !cached) {
    cache.search ??= new Map()
    lruSet(cache.search, digest, data)
  }
  return (task: string, vector: number[] | undefined, limit: number) =>
    data.direct(entries, words(task), vector, limit).slice(0, limit).map(row => row.item)
}

function linkedIndex(entries: Episode[], stemmer: (token: string) => string) {
  const functionWords = common(stemmer)
  const tokens = entries.map(item => terms(item.key + ' ' + item.cue + ' ' + item.quote, stemmer))
  const neighbors = entries.map((): number[] => [])
  const last = new Map<string, number>()
  for (const [i, item] of entries.entries()) {
    const previous = last.get(item.session)
    if (previous !== undefined) {
      neighbors[previous]!.push(i)
      neighbors[i]!.push(previous)
    }
    last.set(item.session, i)
  }
  return { ...scores(tokens), tokens, functionWords, neighbors }
}

/**
 * Rank verified episodes with one round of support from direct matches.
 * A promoted record cannot propagate its score or outrank its supporting match.
 * @param entries - Verified sources from this request only, newest first.
 * @param stemmer - Host's English term normalizer.
 * @param selection - Use only related results for direct injection. DSH can rerank a wider pool.
 * @param cache - Optional owner-local index of ordered, verified inputs.
 * @returns A fixed-budget ranker. The direct stage exposes the order before linking for comparison.
 */
export function prepareLinked<T extends Episode>(
  entries: T[], stemmer: (token: string) => string, selection: 'matches' | 'pool', cache?: RankCache,
) {
  const digest = cache && hash('sha256', JSON.stringify(entries.map(item => [item.key, item.cue, item.quote, item.session])))
  const hit = digest ? lruGet(cache.linked, digest) : undefined
  const data = hit && hit.stemmer === stemmer ? hit.data : linkedIndex(entries, stemmer)
  if (cache && digest && !(hit && hit.stemmer === stemmer)) {
    cache.linked ??= new Map()
    lruSet(cache.linked, digest, { stemmer, data })
  }
  const { direct, postings, functionWords, neighbors, tokens } = data
  return (task: string, vector: number[] | undefined, limit: number, stage: 'direct' | 'linked' = 'linked') => {
    const query = terms(task, stemmer)
    const content = new Set([...query].filter(term => !functionWords.has(term)))
    if (!content.size && selection === 'matches') return []
    const ranked = direct(entries, content.size ? content : query, vector, limit)
    const take = () => ranked.filter(row => selection === 'pool' || row.score > 0).slice(0, limit).map(row => row.item)
    if (stage === 'direct') return take()
    const support = new Map<number, number>()
    const promote = (i: number, amount: number) => support.set(i, Math.max(support.get(i) ?? 0, amount))
    for (const { i, overlap, score } of ranked.slice(0, limit)) {
      const strength = Math.min(overlap, score)
      if (strength <= 0) continue
      for (const j of neighbors[i]!) promote(j, strength)
      for (const term of tokens[i]!) {
        if (query.has(term) || functionWords.has(term) || term.length < 2 || !/\p{L}/u.test(term)) continue
        const linked = postings.get(term)!
        // A pair receives full support. Discount larger groups and ignore common terms.
        if (linked.length < 2 || linked.length > Math.max(2, Math.sqrt(entries.length))) continue
        for (const j of linked) {
          if (j !== i) promote(j, strength * 2 / linked.length)
        }
      }
    }
    for (const row of ranked) {
      const linked = support.get(row.i) ?? 0
      support.delete(row.i)
      if (linked > 0 && linked > row.score) row.score = (row.score + linked) / 2
    }
    // Linked lexical misses outside the initial prefix follow all direct hits in original order.
    for (const i of [...support.keys()].sort((a, b) => a - b)) {
      ranked.push({ item: entries[i]!, i, overlap: 0, score: support.get(i)! / 2 })
    }
    ranked.sort((a, b) => b.score - a.score)
    return take()
  }
}
