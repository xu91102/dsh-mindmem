/** Ten software-engineering state dimensions used in selector prompts and consolidation. */
export const devDimensions = [
  'project.architecture',
  'project.build_test',
  'project.release',
  'project.conventions',
  'project.dependencies',
  'project.pitfalls',
  'project.decisions',
  'project.goals',
  'user.preferences',
  'team.workflows',
] as const

export type DevDimension = (typeof devDimensions)[number]

/** A slot may point to multiple events. IDs are local keys resolved against a single snapshot. */
export interface Slot {
  key: string
  cue: string
  dimension: DevDimension
  time: number
  sources: string[]
}

export function isDimension(value: unknown): value is DevDimension {
  return typeof value === 'string' && devDimensions.some(id => id === value)
}

interface Observation {
  key: string
  time: number
  cue: string
  dimension: DevDimension
  revision: string
  synthesis?: { dimension: DevDimension; cue: string; links: string[] } | null
}

/** A correction or a missing supporting revision invalidates the entire derived state. */
export function projectState(rows: Observation[]): Slot[] {
  const byRevision = new Map(rows.map(item => [item.revision, item.key]))
  return rows.map(({ key, cue, time, dimension, synthesis }) => {
    if (synthesis) {
      const sources = synthesis.links.flatMap(link => byRevision.get(link) ?? [])
      if (sources.length === synthesis.links.length && sources.includes(key)) {
        return { key, time, sources, cue: synthesis.cue, dimension: synthesis.dimension }
      }
    }
    return { key, cue, time, dimension, sources: [key] }
  })
}

/**
 * Include every engineering dimension even when no records currently describe it.
 * @param slots - Current source-linked states.
 * @returns Model-visible groups with no storage coordinates.
 */
export function group(slots: Slot[]): Record<string, (Omit<Slot, 'dimension'> & { id: string })[]> {
  let idNumber = 0
  const groups = Object.groupBy(slots, slot => slot.dimension)
  return Object.fromEntries(devDimensions.map(id => [id,
    (groups[id] ?? []).map(({ key, time, cue, sources }) => ({ id: 'S' + String(++idNumber), key, time, cue, sources })),
  ]))
}

type Identifier = number | string
type Reference = { key: string }

/** Resolve only the S/V identifiers in the actual, possibly truncated, model frame. */
export function resolveSelection(
  slots: Slot[], visible: Reference[], candidates: Reference[],
  S: Identifier[] | Record<string, Identifier[]>, V: Identifier[],
  normalize: (dimension: string) => string,
  invalid: (message: string) => Error,
) {
  const selected = new Map<string, Slot>()
  const groupsByDimension = Array.isArray(S) ? [[undefined, S] as const] : Object.entries(S)
  for (const [expected, ids] of groupsByDimension) {
    const normalizedExpected = expected ? normalize(expected) : undefined
    for (const id of ids) {
      const matches = slots.filter(item => item.dimension === id || item.key === id)
      const slot = typeof id === 'number'
        ? slots.find(item => item.key === visible[id - 1]?.key)
        : matches.length === 1 && matches[0]
      if (!slot || (normalizedExpected && normalizedExpected !== slot.dimension)) {
        throw invalid('Unknown, mismatched or ambiguous state')
      }
      selected.set(slot.key, slot)
    }
  }
  const counts = new Map<string, number>()
  const chosen = [...selected.values()].filter(({ dimension }) => {
    const count = (counts.get(dimension) ?? 0) + 1
    counts.set(dimension, count)
    return count <= 8
  })
  const episodes = V.map((id) => {
    const candidate = typeof id === 'number' ? candidates[id - visible.length - 1] : candidates.find(item => item.key === id)
    if (!candidate) throw invalid('Unknown candidate key')
    return candidate.key
  })
  return { slots: chosen, episodes: [...new Set(episodes)], truncated: chosen.length < selected.size }
}

/** Only accept distinct anchors and sources present in the supplied snapshot. */
export function groundUpdates(
  window: { key: string; time: number }[], updates: Omit<Slot, 'time'>[],
  validCue: (cue: string) => boolean,
): Slot[] | undefined {
  const times = new Map(window.map(row => [row.key, row.time]))
  const anchors = new Set<string>()
  const result: Slot[] = []
  for (const item of updates) {
    const time = times.get(item.key)
    if (time === undefined || anchors.has(item.key) || !item.sources.includes(item.key)
      || item.sources.some(key => !times.has(key)) || !validCue(item.cue)) return
    anchors.add(item.key)
    result.push({ ...item, sources: [...new Set(item.sources)], time })
  }
  return result
}
