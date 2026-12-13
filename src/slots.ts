/** MindMem Appendix A. Scope and ownership are enforced by the project store, independently of attribution. */
import { z } from 'zod'
import { createHash } from 'node:crypto'
import type { MindMemEntry } from './state.ts'

/** Closed taxonomy for attribution and grouping of source-linked observations. */
export const dimension = z.enum([
  'user.reality.context', 'user.preference.life', 'user.history.significant', 'user.goal',
  'user.preference.interaction', 'user.preference.experience_focus', 'user.preference.story',
  'user.preference.relationship', 'user.preference.tension', 'user.psychology.pattern', 'user.support.pattern', 'user.self.view',
  'avatar.identity', 'avatar.capability', 'avatar.goal',
  'role.identity', 'role.background', 'role.values_principles', 'role.inner_landscape', 'role.goal',
  'role.competence', 'role.life_pattern', 'role.expression_style', 'role.affection_style', 'role.social_network',
  'relationship.position', 'relationship.stage', 'relationship.state', 'relationship.framework',
  'relationship.turning_point', 'relationship.milestone', 'relationship.significant_contribution',
  'relationship.gift', 'relationship.emotional_residue', 'relationship.open_loop',
  'memory.emotional_event', 'collective.relationship', 'storyworld.state', 'storyworld.history', 'storyworld.open_loop',
])

const fallback = {
  preference: 'user.preference.interaction', goal: 'user.goal', lesson: 'user.support.pattern',
  project: 'user.reality.context', collaboration: 'relationship.framework', decision: 'relationship.framework',
} satisfies Record<MindMemEntry['kind'], z.infer<typeof dimension>>

/** A slot may point to multiple events. IDs are local keys resolved against a single snapshot. */
export interface Slot {
  key: string
  cue: string
  dimension: z.infer<typeof dimension>
  time: number
  sources: string[]
}

/**
 * Project active memories into state independently of candidate ranking.
 * @param rows - Current visible entries.
 * @returns State records keyed by the anchor source.
 */
export function project(rows: MindMemEntry[]): Slot[] {
  const byRevision = new Map(rows.map(item => [revision(item), item.key]))
  return rows.map(({ key, cue, time, kind, slot, synthesis }) => {
    if (synthesis) {
      const sources = synthesis.links.flatMap(link => byRevision.get(link) ?? [])
      if (sources.length === synthesis.links.length && sources.includes(key)) {
        return { key, time, sources, cue: synthesis.cue, dimension: synthesis.dimension }
      }
    }
    return { key, cue, time, dimension: slot ?? fallback[kind], sources: [key] }
  })
}

/**
 * Include every dimension even when no records currently describe it.
 * @param slots - Current source-linked states.
 * @returns Model-visible groups with no storage coordinates.
 */
export function group(slots: Slot[]): Record<string, (Omit<Slot, 'dimension'> & { id: string })[]> {
  let idNumber = 0
  const groups = Object.groupBy(slots, slot => slot.dimension)
  return Object.fromEntries(dimension.options.map(id => [id,
    (groups[id] ?? []).map(({ key, time, cue, sources }) => ({ id: 'S' + String(++idNumber), key, time, cue, sources })),
  ]))
}

/**
 * Identify one exact source version across corrections and re-creation under the same key.
 * @param row - Admitted historical observation.
 * @returns Opaque local reference for durable links.
 */
export function revision(row: MindMemEntry): string {
  return createHash('sha256').update(JSON.stringify([row.key, row.session, row.seq, row.time, row.digest])).digest('hex')
}
