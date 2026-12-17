/** MindMem configuration schema and startup validation. */
import { isAbsolute, resolve } from 'node:path'
import z from '@deepseek-ai/schemastery'
import { HarnessError } from '@deepseek-ai/dsh-llm'
import { MAX_TIMER_DELAY_MS } from '@deepseek-ai/dsh-timeout'

/** Per-project retention and per-request cost limits. */
export interface Config {
  /** Local verified BGE-small-zh directory, empty for keyword selection. */
  modelDirectory: string
  /** Optional trusted localhost Qwen3 embeddings service. Omit to disable network access. */
  semanticPort?: number
  /** Embedding model identifier sent to the local semanticPort endpoint. */
  semanticModel?: string
  /** Index only original turns and prefer shorter quotes below the strongest matches. */
  compactSemantic?: boolean
  /** Preserve non-expired evicted entries in a cold archive table for search/recall fallback. */
  archiveEvicted?: boolean
  /** The model assesses durable user statements by default. Set false for read-only user facts. */
  autoExtract?: boolean
  /** Enable opt-in post-turn lesson capture backed by tool execution evidence. */
  postTurnLessons?: boolean
  /** Ask the current model to match past conditions to the current task before injection. */
  preflightLessons?: boolean
  /** Trusted test tools that return a structured verification receipt for a single localized edit. */
  verifiedPatchTools?: string[]
  /** Keep typed checker failures local to the same task and file version. */
  learnPatchFailures?: boolean
  /** Require a model decision on checked edits before retaining new patch evidence. */
  reviewPatchRetention?: boolean
  /** Ask the model which checked edits apply even when the whole menu fits. */
  reviewPatchRecall?: boolean
  /** Give the actor verification counts and scope, separating tentative conditions from observed facts. */
  calibratePatches?: boolean
  /** Infer task-specific conditions from verified outcomes in this project and explicitly linked sources. */
  synthesizeRepairs?: boolean
  /** Host-authorized, directional sharing of verified execution lessons between exact local directories. */
  lessonLinks?: { from: string; to: string }[]
  /** Let the main model assess small verified execution histories without a second selection step. */
  directLessonLimit?: number
  /** @deprecated Accepted for existing profiles. No effect on model decisions. */
  projectStatements?: boolean
  /** @deprecated Accepted for existing profiles. No effect on model decisions. */
  teamStatements?: boolean
  /** @deprecated Accepted for existing profiles. No effect on model decisions. */
  workflowStatements?: boolean
  /** Opt in to a logged model pass over a wider read-only pool of verified quotes. */
  evidenceCandidates?: number
  /** Rank original project notes with local embeddings for model selection. */
  localEvidence?: boolean
  /** Ask the model to check intermediate evidence for linked questions. */
  adaptiveEvidence?: boolean
  /** Use a local candidate menu and let the selector request date arithmetic. */
  structuredEvidence?: boolean
  /** Optional local Qwen3 cross-encoder for a shortlist of up to three times the candidate limit. */
  rerankPort?: number
  /** New same-scope observations needed to trigger consolidation. */
  consolidateEvery: number
  /** Max recent records read by a consolidation job. */
  consolidationWindow: number
  /** Public identity used by the memory selector. */
  role: string
  /** Recent visible user turns in the current session. */
  recentTurns: number
  /** Combined limit for deduplicated historical evidence. */
  maxEvidence: number
  /** Initial episodic candidates available alongside the full state. */
  maxCandidates: number
  /** @deprecated Accepted for existing profiles. No effect on model decisions. */
  directReadLimit?: number
  /** @deprecated Accepted for existing profiles. No effect on model decisions. */
  simpleCandidates?: number
  simpleMaxTokens?: number
  /** Maximum live keys per scope. */
  maxEntries: number
  /** Duration in milliseconds for which a source remains eligible. */
  maxAgeMs: number
  /** Combined UTF-8 bytes of the selection prompt and JSON body. */
  maxInputBytes: number
  /** UTF-8 limit on one complete recalled message. */
  maxContextBytes: number
  /** Auxiliary output token cap. */
  maxTokens: number
  /** Combined selection and evidence deadline in milliseconds. */
  timeoutMs: number
}

/** Deployments supply explicit limits. */
export const Config: z<Config> = z.object({
  modelDirectory: z.string().required(),
  semanticPort: z.number(),
  semanticModel: z.string(),
  compactSemantic: z.boolean(),
  archiveEvicted: z.boolean(),
  autoExtract: z.boolean(),
  postTurnLessons: z.boolean(),
  preflightLessons: z.boolean(),
  verifiedPatchTools: z.array(z.string()),
  learnPatchFailures: z.boolean(),
  reviewPatchRetention: z.boolean(),
  reviewPatchRecall: z.boolean(),
  calibratePatches: z.boolean(),
  synthesizeRepairs: z.boolean(),
  directLessonLimit: z.number(),
  lessonLinks: z.array(z.object({ from: z.string().required(), to: z.string().required() })),
  projectStatements: z.boolean(),
  teamStatements: z.boolean(),
  workflowStatements: z.boolean(),
  evidenceCandidates: z.number(),
  localEvidence: z.boolean(),
  adaptiveEvidence: z.boolean(),
  structuredEvidence: z.boolean(),
  rerankPort: z.number(),
  consolidateEvery: z.number().required(),
  consolidationWindow: z.number().required(),
  role: z.string().required(),
  recentTurns: z.number().required(),
  maxEvidence: z.number().required(),
  maxCandidates: z.number().required(),
  directReadLimit: z.number(),
  simpleCandidates: z.number(),
  simpleMaxTokens: z.number(),
  maxAgeMs: z.number().required(),
  maxEntries: z.number().required(),
  maxInputBytes: z.number().required(),
  maxContextBytes: z.number().required(),
  maxTokens: z.number().required(),
  timeoutMs: z.number().required(),
})

const booleanFlags = new Set([
  'archiveEvicted', 'reviewPatchRecall', 'reviewPatchRetention', 'synthesizeRepairs', 'calibratePatches',
  'learnPatchFailures', 'compactSemantic', 'autoExtract', 'postTurnLessons', 'preflightLessons',
  'projectStatements', 'teamStatements', 'workflowStatements', 'localEvidence', 'adaptiveEvidence', 'structuredEvidence',
])

const stringFields = new Set(['modelDirectory', 'role', 'semanticModel'])

function validateLegacyConfig(config: Config) {
  if (config.workflowStatements && !config.teamStatements) {
    throw new HarnessError('mindmem: workflowStatements requires teamStatements', 'MINDMEM_INVALID_CONFIG')
  }
  if (config.teamStatements && !config.projectStatements) {
    throw new HarnessError('mindmem: teamStatements requires projectStatements', 'MINDMEM_INVALID_CONFIG')
  }
}

export function validateConfig(config: Config) {
  if (!config.role.trim()) throw new HarnessError('mindmem: invalid role', 'MINDMEM_INVALID_CONFIG')
  if (config.semanticModel !== undefined && (!config.semanticModel.trim() || config.semanticModel.length > 160)) {
    throw new HarnessError('mindmem: invalid semanticModel', 'MINDMEM_INVALID_CONFIG')
  }
  if (config.preflightLessons && !config.postTurnLessons) {
    throw new HarnessError('mindmem: preflightLessons requires postTurnLessons', 'MINDMEM_INVALID_CONFIG')
  }
  if (config.directLessonLimit !== undefined && (!config.postTurnLessons || config.directLessonLimit > config.maxEvidence)) {
    throw new HarnessError('mindmem: invalid directLessonLimit', 'MINDMEM_INVALID_CONFIG')
  }
  const tools = config.verifiedPatchTools ?? []
  if (!Array.isArray(tools) || tools.length > 32 || (tools.length && !config.directLessonLimit)
    || tools.some(tool => typeof tool !== 'string' || !/^[a-zA-Z0-9_.-]{1,128}$/u.test(tool))) {
    throw new HarnessError('mindmem: invalid verifiedPatchTools or missing directLessonLimit', 'MINDMEM_INVALID_CONFIG')
  }
  if (config.reviewPatchRecall && !tools.length) {
    throw new HarnessError('mindmem: reviewPatchRecall requires verifiedPatchTools', 'MINDMEM_INVALID_CONFIG')
  }
  if (config.reviewPatchRetention && !tools.length) {
    throw new HarnessError('mindmem: reviewPatchRetention requires verifiedPatchTools', 'MINDMEM_INVALID_CONFIG')
  }
  if (config.learnPatchFailures && !tools.length) {
    throw new HarnessError('mindmem: learnPatchFailures requires verifiedPatchTools', 'MINDMEM_INVALID_CONFIG')
  }
  if (config.calibratePatches && !tools.length) {
    throw new HarnessError('mindmem: calibratePatches requires verifiedPatchTools', 'MINDMEM_INVALID_CONFIG')
  }
  if (config.synthesizeRepairs && !config.learnPatchFailures) {
    throw new HarnessError('mindmem: synthesizeRepairs requires learnPatchFailures', 'MINDMEM_INVALID_CONFIG')
  }
  const links = config.lessonLinks ?? []
  if (!Array.isArray(links) || links.length > 32 || (links.length && !config.postTurnLessons)
    || links.some(link => !link || link.from === link.to || [link.from, link.to].some(path =>
      typeof path !== 'string' || !isAbsolute(path) || path.includes('\0') || resolve(path) !== path))) {
    throw new HarnessError('mindmem: invalid lessonLinks', 'MINDMEM_INVALID_CONFIG')
  }
  const sources = new Map<string, Set<string>>()
  for (const { from, to } of links) {
    const group = sources.get(to) ?? new Set<string>()
    group.add(from)
    sources.set(to, group)
  }
  for (const [key, value] of Object.entries(config)) {
    if (key === 'lessonLinks' || key === 'verifiedPatchTools' || stringFields.has(key)) continue
    if (booleanFlags.has(key)) {
      if (typeof value !== 'boolean') throw new HarnessError('mindmem: invalid ' + key, 'MINDMEM_INVALID_CONFIG')
      continue
    }
    if (!Number.isSafeInteger(value) || value <= 0) throw new HarnessError('mindmem: invalid ' + key, 'MINDMEM_INVALID_CONFIG')
  }
  if (config.semanticPort !== undefined && config.semanticPort > 65535) {
    throw new HarnessError('mindmem: invalid semanticPort', 'MINDMEM_INVALID_CONFIG')
  }
  validateLegacyConfig(config)
  if (config.structuredEvidence && !config.adaptiveEvidence) {
    throw new HarnessError('mindmem: structuredEvidence requires adaptiveEvidence', 'MINDMEM_INVALID_CONFIG')
  }
  if (config.adaptiveEvidence && !config.localEvidence) {
    throw new HarnessError('mindmem: adaptiveEvidence requires localEvidence', 'MINDMEM_INVALID_CONFIG')
  }
  if (config.localEvidence && (!config.semanticPort || config.compactSemantic || config.evidenceCandidates || config.rerankPort)) {
    throw new HarnessError('mindmem: localEvidence requires semanticPort alone', 'MINDMEM_INVALID_CONFIG')
  }
  if (config.compactSemantic && !config.semanticPort) {
    throw new HarnessError('mindmem: compactSemantic missing semanticPort', 'MINDMEM_INVALID_CONFIG')
  }
  if (config.rerankPort !== undefined && (!config.semanticPort || config.rerankPort > 65535)) {
    throw new HarnessError('mindmem: invalid rerankPort or missing semanticPort', 'MINDMEM_INVALID_CONFIG')
  }
  if (config.evidenceCandidates !== undefined
    && (!config.compactSemantic || config.rerankPort || config.evidenceCandidates <= config.maxCandidates)) {
    throw new HarnessError('mindmem: evidenceCandidates requires compactSemantic, a wider pool and no rerankPort', 'MINDMEM_INVALID_CONFIG')
  }
  if (config.consolidateEvery > Math.min(config.maxEntries, config.consolidationWindow)) {
    throw new HarnessError('mindmem: invalid consolidation window', 'MINDMEM_INVALID_CONFIG')
  }
  if (config.timeoutMs > MAX_TIMER_DELAY_MS) throw new HarnessError('mindmem: invalid timeoutMs', 'MINDMEM_INVALID_CONFIG')
  return { tools, sources }
}
