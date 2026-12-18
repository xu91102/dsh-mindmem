/** Engineering-native state taxonomy with transparent normalization from legacy Appendix A slots. */
import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { MindMemEntry } from './state.ts'
import { devDimensions, projectState, type DevDimension, type Slot } from '../plugins/mindmem/core/state.ts'

export { devDimensions, group, type DevDimension, type Slot } from '../plugins/mindmem/core/state.ts'

/** Legacy Appendix A dimensions retained for transparent read migration of existing SQLite stores. */
export const legacyDimensions = [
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
] as const

const legacyMapping: Record<(typeof legacyDimensions)[number], DevDimension> = {
  'user.reality.context': 'project.conventions',
  'user.preference.life': 'user.preferences',
  'user.history.significant': 'project.conventions',
  'user.goal': 'project.goals',
  'user.preference.interaction': 'user.preferences',
  'user.preference.experience_focus': 'user.preferences',
  'user.preference.story': 'user.preferences',
  'user.preference.relationship': 'user.preferences',
  'user.preference.tension': 'user.preferences',
  'user.psychology.pattern': 'project.conventions',
  'user.support.pattern': 'project.pitfalls',
  'user.self.view': 'project.conventions',
  'avatar.identity': 'project.conventions',
  'avatar.capability': 'project.architecture',
  'avatar.goal': 'project.goals',
  'role.identity': 'project.conventions',
  'role.background': 'project.conventions',
  'role.values_principles': 'project.decisions',
  'role.inner_landscape': 'project.conventions',
  'role.goal': 'project.goals',
  'role.competence': 'project.architecture',
  'role.life_pattern': 'project.conventions',
  'role.expression_style': 'user.preferences',
  'role.affection_style': 'user.preferences',
  'role.social_network': 'team.workflows',
  'relationship.position': 'team.workflows',
  'relationship.stage': 'team.workflows',
  'relationship.state': 'team.workflows',
  'relationship.framework': 'project.decisions',
  'relationship.turning_point': 'project.decisions',
  'relationship.milestone': 'project.decisions',
  'relationship.significant_contribution': 'team.workflows',
  'relationship.gift': 'team.workflows',
  'relationship.emotional_residue': 'team.workflows',
  'relationship.open_loop': 'team.workflows',
  'memory.emotional_event': 'project.pitfalls',
  'collective.relationship': 'team.workflows',
  'storyworld.state': 'project.conventions',
  'storyworld.history': 'project.conventions',
  'storyworld.open_loop': 'project.conventions',
}

const devSet = new Set<string>(devDimensions)

/** Map either a dev-native dimension or a legacy Appendix A dimension to its canonical dev slot. */
export function normalizeDimension(value: string): DevDimension {
  if (devSet.has(value)) return value as DevDimension
  return Object.hasOwn(legacyMapping, value)
    ? legacyMapping[value as (typeof legacyDimensions)[number]]
    : 'project.conventions'
}

/** Closed taxonomy accepting both dev-native slots and legacy Appendix A slots (normalized on parse). */
export const dimension = z.union([z.enum(devDimensions), z.enum(legacyDimensions)]).transform(normalizeDimension)

const fallback = {
  preference: 'user.preferences',
  goal: 'project.goals',
  lesson: 'project.pitfalls',
  project: 'project.conventions',
  collaboration: 'team.workflows',
  decision: 'project.decisions',
} satisfies Record<MindMemEntry['kind'], DevDimension>

/** Adapt DSH history, including legacy dimensions, without exposing storage addresses. */
export function project(rows: MindMemEntry[]): Slot[] {
  return projectState(rows.map(row => ({
    key: row.key, time: row.time, cue: row.cue, revision: revision(row),
    dimension: row.slot ? normalizeDimension(row.slot) : fallback[row.kind],
    synthesis: row.synthesis && { ...row.synthesis, dimension: normalizeDimension(row.synthesis.dimension) },
  })))
}

/**
 * Identify one exact source version across corrections and re-creation under the same key.
 * @param row - Admitted historical observation.
 * @returns Opaque local reference for durable links.
 */
export function revision(row: MindMemEntry): string {
  return createHash('sha256').update(JSON.stringify([row.key, row.session, row.seq, row.time, row.digest])).digest('hex')
}
