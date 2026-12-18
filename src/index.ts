/**
 * Opt-in project memory. Only completed direct user turns supply evidence.
 * @module @deepseek-ai/dsh-mindmem
 */
import { strict as assert } from 'node:assert'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-commands'
import type { ModelSelection, PreStepDecision } from '@deepseek-ai/dsh-agent'
import { createUserMessage, type UserMessage } from '@deepseek-ai/dsh-llm'
import type { Session } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-session-query'
import type {} from '@deepseek-ai/dsh-working-directory'
import { deadline } from '@deepseek-ai/dsh-timeout'
import { failureCode } from '../plugins/mindmem/core/diagnostics.ts'
import { conflict, manage, proposal, type Pending } from './commands.ts'
import { Config, validateConfig } from './config.ts'
import { refine } from './evidence.ts'
import { declinesMemory, privateInput, writeIntent } from './intake.ts'
import { calibrate, counterexamples, positiveKey, shortlist } from './patch.ts'
import {
  lastReplay,
  observeAssistantEvent,
  observeToolEvent,
  reflectTurn,
  shouldReflectTurn,
  type TurnTrace,
} from './post-turn.ts'
import { assess, checkConditions, reason, recent, request, synthesize, type Choice, type Evidence } from './reasoner.ts'
import { createRepairBridge, linkedKey, shareable } from './repair-bridge.ts'
import { loadEncoder, prepareRecall } from './retrieval.ts'
import { createVectorCache, semanticPool } from './semantic.ts'
import { project, revision } from './slots.ts'
import { directText, fingerprint, isPatch, Projects, rawDirectText, sensitive, spec, type MindMemEntry } from './state.ts'
import { render, replayTargets, verifyAll } from './verify.ts'
import { memoryAccess, optedOut } from '../plugins/mindmem/intent.ts'
import { prepareLinked, stemEnglish } from '../plugins/mindmem/ranking.ts'

export { Config } from './config.ts'
export { render } from './verify.ts'
export { preparePatchInquiry, preparePatchDiagnosis, patchReview, type PatchAssessment, type PatchReview } from './investigation.ts'
export { preparePatch, patchVerified, patchRejection, type PatchProblem } from './repair.ts'
export type {} from './reasoner.ts'

/** Cordis plugin identity. */
export const name = 'mindmem'
/** Require exact history reads, without enabling full-text search. */
export const inject = ['agents', 'commands', 'llm', 'sessions', 'sessionQuery', 'workingDirectory', 'storageDomain']

function workspace(ctx: Context, session: Session) {
  const { cwd, parentSession } = session.header
  if (cwd && !session.header.origin && !parentSession
    && !ctx.workingDirectory.host(session) && ctx.workingDirectory.get(session) === cwd) return cwd
}

function injectEvidence(decision: Extract<PreStepDecision, { kind: 'enter' }>, text: string | undefined, budget: number) {
  if (!text || Buffer.byteLength(text) > budget) return decision
  const recall = createUserMessage({ content: [{ type: 'text', text }], source: { kind: name, form: 'recall' } })
  return { ...decision, messages: decision.messages.concat(recall) }
}

const publications = new WeakMap<Session, Set<Promise<void>>>()

/** Wait for this session's authorized writes and consolidation before exporting or testing recall. */
export async function whenPublished(session: Session): Promise<void> {
  const pending = publications.get(session)
  while (pending?.size) await Promise.all([...pending])
}

/**
 * Register the admission and commit listeners for this plugin lifetime.
 * @param ctx - Local DSH services.
 * @param config - Required limits.
 * @returns Resolves once project storage and listeners are ready.
 */
export async function apply(ctx: Context, config: Config): Promise<void> {
  const { tools, sources } = validateConfig(config)
  const domain = await ctx.storageDomain.open(spec)
  const encoder = await loadEncoder(config.modelDirectory).catch(async (error: unknown) => {
    await domain.close().catch(() => ctx.logger.warn('mindmem: storage cleanup failed after encoder initialization'))
    throw error
  })
  const projects = new Projects(domain, config.maxEntries, config.maxAgeMs, encoder, Boolean(config.archiveEvicted),
    () => ctx.logger.warn('mindmem: retrying vector cleanup on the next write or restart'))

  const linkedLessons = async (cwd: string, local: MindMemEntry[], signal: AbortSignal): Promise<Evidence[]> => {
    const imported: Evidence[] = []
    for (const from of sources.get(cwd) ?? []) {
      const rows = (await projects.read(from)).filter(shareable).slice(0, config.maxCandidates)
      for (const row of await verifyAll(ctx, from, rows, signal)) {
        if (row.staleFiles?.length || !row.reuseDigest) continue
        const key = linkedKey(from, row)
        if (local.some(item => item.key === key)) continue
        imported.push({ ...row, vector: projects.vectorFor(row), key, relatedProject: true, synthesis: undefined, reuseDigest: undefined, pinned: undefined })
        if (imported.length >= config.maxCandidates) return imported
      }
    }
    return imported
  }

  const liveEvidence = async (cwd: string, local: MindMemEntry[], linked: boolean, signal: AbortSignal) => {
    const peers = linked ? [...sources.get(cwd) ?? []] : []
    const verified = peers.length ? await linkedLessons(cwd, local, signal) : []
    const snapshot = await projects.readTogether([cwd, ...peers], cwd)
    const current = snapshot.get(cwd)!
    const aliases = new Map(peers.flatMap(from => snapshot.get(from)!.filter(shareable)
      .map(row => [linkedKey(from, row), row] as const)))
    const related = verified.flatMap(item => {
      const latest = aliases.get(item.key)
      return latest && !current.some(row => row.key === item.key) ? [{ ...item, feedback: latest.feedback }] : []
    })
    return { current, related }
  }

  const vectorCache = createVectorCache()
  const pending = new WeakMap<Session, Pending>()
  const traces = new WeakMap<Session, TurnTrace>()
  const writeRefused = new WeakSet<Session>()
  const recallOptedOut = new WeakSet<Session>()
  const running = new Set<string>()
  const jobs = new Set<Promise<void>>()
  const lifetime = new AbortController()

  const trackJob = (session: Session, job: Promise<void>) => {
    const tasks = publications.get(session) ?? new Set<Promise<void>>()
    publications.set(session, tasks)
    tasks.add(job)
    jobs.add(job)
    void job.finally(() => {
      jobs.delete(job)
      tasks.delete(job)
    })
  }

  const repairBridge = createRepairBridge({
    ctx, config, projects, tools, sources, traces, writeRefused, lifetime, workspace, trackJob,
  })

  const maybeConsolidate = async (session: Session, cwd: string, route: ModelSelection, lesson: boolean) => {
    if (lifetime.signal.aborted) return
    const scope = JSON.stringify([cwd, lesson])
    if (running.has(scope)) return
    running.add(scope)
    try {
      const rows = (await projects.read(cwd)).filter(item =>
        !isPatch(item) && !item.key.startsWith('global:') && item.key.startsWith('lesson:') === lesson).slice(0, config.consolidationWindow)
      if (rows.filter(item => item.synthesis === undefined).length < config.consolidateEvery) return
      using timer = deadline(lifetime.signal, config.timeoutMs, 'MINDMEM_TIMEOUT')
      const window = await verifyAll(ctx, cwd, rows.reverse(), timer.signal)
      if (window.length < config.consolidateEvery || workspace(ctx, session) !== cwd) return
      const updates = await synthesize(ctx, session, route, window, config, timer.signal)
      timer.signal.throwIfAborted()
      await projects.consolidate(cwd, window, updates)
    } finally {
      running.delete(scope)
    }
  }

  ctx.effect(() => async () => {
    lifetime.abort()
    await Promise.allSettled(jobs)
    vectorCache.clear()
    await projects.close()
  })

  ctx.commands.register({
    name: 'memory',
    description: '查看、检索和管理个人偏好、项目规则与经验',
    input: { hint: '[list | search 关键词 | show 键 | set 键 原文 | pin 键 | unpin 键 | forget 键]' },
    handler: async ({ agent, commandId, rawInput, signal }) => {
      const { session } = agent
      const cwd = workspace(ctx, session)
      const task = 'memory ' + (rawInput.trim() || 'list')
      if (!cwd || sensitive(task)) return { kind: 'error', text: 'Only local, non-sensitive memory commands are supported.' }
      using timer = deadline(AbortSignal.any([signal, lifetime.signal]), config.timeoutMs, 'MINDMEM_TIMEOUT')
      const action = await manage(ctx, projects, config, cwd, task, await projects.read(cwd), timer.signal, true, render)
      if (typeof action === 'string') return { kind: 'success', text: action }
      const source = (await session.readEvents()).findLast(e => e.type === 'command/run' && e.data.commandId === commandId)
      assert(source, 'Command registry must log the user input before execution')
      const { fact, previous } = action
      const stored = await projects.change(cwd, fact.key, previous, {
        ...fact, session: session.id, seq: source.seq, time: source.time, start: task.length - fact.quote.length,
        length: fact.quote.length, manual: true,
      })
      return stored ? { kind: 'success', text: '已保存 ' + fact.key } : { kind: 'error', text: conflict }
    },
  })

  ctx.on('session/event', (session, event) => {
    const trace = traces.get(session)
    if (trace) {
      if (event.type === 'tool/call' || event.type === 'tool/result') observeToolEvent(trace, event)
      else if (event.type === 'assistant/message') observeAssistantEvent(trace, event)
    }
    const record = pending.get(session)
    if (record && event.type === 'user/message' && event.data.id === record.message.id) {
      const text = directText(event.data)
      if (record.fact.spans?.length === 2 && text) {
        const base = record.sourceTask ? text.indexOf(record.sourceTask) : -1
        const [s0, s1] = record.fact.spans
        if (base >= 0 && s0 && s1) {
          record.source = {
            seq: event.seq, time: event.time, start: base + s0.start,
            spans: [
              { start: base + s0.start, length: s0.length },
              { start: base + s1.start, length: s1.length },
            ],
          }
        }
      } else {
        const start = text?.indexOf(record.fact.quote)
        if (start !== undefined && start >= 0) record.source = { seq: event.seq, time: event.time, start }
      }
    }
    if (event.type !== 'turn/end') return
    writeRefused.delete(session)
    recallOptedOut.delete(session)
    if (record) {
      pending.delete(session)
      if (event.data.reason.kind === 'completed' && record.source && workspace(ctx, session) === record.cwd) {
        const { quote, ...state } = record.fact
        const next: MindMemEntry & { quote: string; manual: boolean } = {
          ...state, quote, manual: record.manual,
          seq: record.source.seq, time: record.source.time, start: record.source.start,
          ...(record.source.spans ? { spans: record.source.spans } : {}),
          session: session.id, length: quote.length,
        }
        const saved = projects.change(record.cwd, next.key, record.previous, next, record.unavailable)
        trackJob(session, saved.then(async (ok) => {
          if (ok && record.route) await maybeConsolidate(session, record.cwd, record.route, next.key.startsWith('lesson:'))
        }).catch(() => {
          ctx.logger.warn('mindmem: failed to publish memory or consolidate state')
        }))
      }
    }
    if (!trace) return
    traces.delete(session)
    const patchUpdates: Promise<void>[] = []
    if (!trace.suppressed && event.data.reason.kind === 'completed' && workspace(ctx, session) === trace.cwd) {
      for (const { entry, after } of trace.recalled?.values() ?? []) {
        if (entry.historicalPatch) {
          if (trace.patchTaskChanged) continue
          patchUpdates.push(repairBridge.recordPatchFeedback(session, trace, entry, after))
          continue
        }
        const replay = lastReplay(trace, { entry, after })
        if (replay) {
          trackJob(session, projects.feedback(trace.cwd, entry, !replay.isError, replay.time)
            .catch(() => { ctx.logger.warn('mindmem: could not record reuse feedback') }))
        }
      }
    }
    if (shouldReflectTurn(trace, event.data.reason.kind) && !lifetime.signal.aborted && workspace(ctx, session) === trace.cwd) {
      trackJob(session, (async () => {
        using timer = deadline(lifetime.signal, config.timeoutMs, 'MINDMEM_TIMEOUT')
        if (patchUpdates.length) await Promise.all(patchUpdates)
        const { active, cold } = await projects.readLocal(trace.cwd)
        const entries = active.concat(cold.filter(row => isPatch(row) || trace.recalled?.has(row.key)))
        const checked = trace.tools.some(t => t.name && tools.includes(t.name))
        if (checked) {
          await repairBridge.publishCheckedPatches(session, trace, entries, timer.signal)
          return
        }
        const verifiedLessons = await verifyAll(ctx, trace.cwd, entries.filter(item => item.key.startsWith('lesson:')), timer.signal)
        const candidate = await reflectTurn(ctx, session, trace, verifiedLessons, config, timer.signal)
        timer.signal.throwIfAborted()
        if (!candidate || workspace(ctx, session) !== trace.cwd) return
        if (isPatch(candidate.fact)) return
        let key = candidate.fact.key
        let previous: MindMemEntry | undefined
        let failedAt: number | undefined
        if (candidate.decision === 'update') {
          const existing = entries.find(item => item.key === key)
          if (!existing || existing.pinned || existing.manual !== false || existing.sourceKind !== 'execution'
            || !verifiedLessons.some(item => item.key === key)) return
          const seen = trace.recalled?.get(key)
          const failed = seen && lastReplay(trace, seen)
          if (failed?.isError && candidate.fact.evidence.some(anchor => anchor.seq === failed.seq)) {
            previous = existing
            failedAt = failed.time
          } else if (seen?.entry.reuseDigest && candidate.fact.evidence.some(anchor =>
            anchor.type === 'tool/call' && anchor.digest === seen.entry.reuseDigest)) return
        }
        if (!previous && (entries.some(item => item.key === key) || cold.some(item => item.key === key))) {
          key += '-' + fingerprint(candidate.fact.quote).slice(0, 16)
          if (entries.some(item => item.key === key)) return
        }
        const payload = {
          ...candidate.fact, key, session: session.id, seq: candidate.seq, time: candidate.time,
          start: candidate.start, length: candidate.length, manual: false,
        }
        if (Buffer.byteLength(JSON.stringify(payload)) > config.maxContextBytes) return
        const validLessonRevs = new Set(verifiedLessons.map(revision))
        const unavailable = new Set(
          active.concat(cold).filter(item => item.key.startsWith('lesson:')).map(revision).filter(id => !validLessonRevs.has(id)),
        )
        const stored = await projects.change(trace.cwd, key, previous, payload, unavailable, failedAt)
        if (stored) await maybeConsolidate(session, trace.cwd, trace.route, true)
      })().catch(() => {
        ctx.logger.warn('mindmem: failed to publish post-turn lesson')
      }))
    }
  })

  ctx.on('agent/pre-step', async ({ agent, modelSelection, turn, signal }, next): Promise<PreStepDecision> => {
    const decision = await next()
    if (decision.kind === 'reject' || signal.aborted) return decision
    const userMessages = decision.messages.filter(item => item.source.kind === 'user')
    const message = userMessages.at(-1)
    const { session } = agent
    const cwd = workspace(ctx, session)
    const shouldSuppressText = (text: string) =>
      /^memory(?:\s|$)/u.test(text)
      || sensitive(text)
      || Buffer.byteLength(text) > config.maxInputBytes
      || optedOut(text)
      || privateInput(text)
      || declinesMemory(text)
    const steerSuppressed = userMessages.some((item) => {
      const text = rawDirectText(item)
      return text === undefined || shouldSuppressText(text)
    })
    for (const item of userMessages) {
      // An attachment prevents learning from the message, but cannot cancel a refusal.
      const text = item.content.filter(block => block.type === 'text').map(block => block.text).join('').trim()
      if (!text) continue
      if (optedOut(text)) {
        recallOptedOut.add(session)
        writeRefused.add(session)
        if (pending.get(session)?.manual === false) pending.delete(session)
      } else if (declinesMemory(text)) {
        writeRefused.add(session)
        if (pending.get(session)?.manual === false) pending.delete(session)
      }
    }
    const activeTrace = config.postTurnLessons ? traces.get(session) : undefined
    if (activeTrace && activeTrace.turn === turn) {
      activeTrace.route = modelSelection
      if (userMessages.some(item => rawDirectText(item) !== activeTrace.userPrompt)) activeTrace.patchTaskChanged = true
      if (steerSuppressed) activeTrace.suppressed = true
    }
    if (!message || !cwd) return decision
    const raw = rawDirectText(message)
    const startSuppressedTrace = () => {
      if (config.postTurnLessons && traces.get(session)?.turn !== turn) {
        traces.set(session, { turn, cwd, route: modelSelection, userPrompt: '', suppressed: true, tools: [] })
      }
    }
    if (!raw) {
      startSuppressedTrace()
      return decision
    }
    using timer = deadline(AbortSignal.any([signal, lifetime.signal]), config.timeoutMs, 'MINDMEM_TIMEOUT')
    try {
      const respond = (text: string) => injectEvidence(decision, text, config.maxContextBytes)
      if (/^memory(?:\s|$)/u.test(raw)) {
        startSuppressedTrace()
        if (sensitive(raw)) return respond('Only local, non-sensitive memory commands are supported.')
        const entries = await projects.read(cwd)
        timer.signal.throwIfAborted()
        const action = await manage(ctx, projects, config, cwd, raw, entries, timer.signal, false, render)
        if (typeof action === 'string') return respond(action)
        const { fact, previous } = action
        pending.set(session, { cwd, message, manual: true, fact, previous })
        return respond('Project memory scheduled for storage after successful completion.')
      }
      if (recallOptedOut.has(session) || Buffer.byteLength(raw) > config.maxInputBytes || memoryAccess(raw) === 'off') {
        startSuppressedTrace()
        return decision
      }
      const task = raw
      const { active: entries, cold } = await projects.readLocal(cwd)
      timer.signal.throwIfAborted()
      const declined = declinesMemory(task) || writeRefused.has(session)
      const local = entries.concat(cold)
      if (steerSuppressed || declined) {
        startSuppressedTrace()
      } else if (config.postTurnLessons && traces.get(session)?.turn !== turn) {
        const patchRevisions = tools.length ? new Map(local.filter(isPatch).map(row => [row.key, revision(row)])) : undefined
        traces.set(session, {
          turn, cwd, route: modelSelection, userPrompt: task, verifiedPatchTools: tools,
          patchTaskChanged: userMessages.some(item => rawDirectText(item) !== task),
          learnPatchFailures: config.learnPatchFailures, patchRevisions, suppressed: false, tools: [],
        })
      }
      const mayWrite = !declined && writeIntent(task, config).mayWrite
      const active = await verifyAll(ctx, cwd, entries, timer.signal, tools, config.learnPatchFailures)
      const imported = await linkedLessons(cwd, local, timer.signal)
      // Only verified records can enter selection. Archived edits use the same menu as live edits.
      const limit = Math.min(8, config.maxCandidates)
      const candidates = cold.length ? prepareLinked(cold.map(row => ({ ...row, quote: row.cue })), stemEnglish, 'pool')(
        task, undefined, limit,
      ) : []
      const archivedVerified = await verifyAll(ctx, cwd, candidates, timer.signal, tools, config.learnPatchFailures)
      const own = active.concat(archivedVerified)
      const disputed = config.calibratePatches ? counterexamples(own) : undefined
      const patches = await shortlist(task, own, config.directLessonLimit ?? 0, disputed,
        (system, input) => request(ctx, session, modelSelection, system, input, config, timer.signal),
        config.maxInputBytes, config.reviewPatchRecall)
      timer.signal.throwIfAborted()
      const all = own.filter(row => !isPatch(row)).concat(imported)
      const transfer = config.synthesizeRepairs && !repairBridge.inspectFirst && !steerSuppressed
        ? await repairBridge.synthesizeFor(session, cwd, modelSelection, task, timer.signal).catch((error: unknown) => {
          if (!timer.signal.aborted) ctx.logger.warn('mindmem: repair advice (' + failureCode(error) + ')')
          return undefined
        }) : undefined
      if (!all.length && !patches.length && !mayWrite && !transfer) return decision
      // Only the active window is eligible for direct lessons. Archive candidates require selection.
      const executions = active.filter(row => row.sourceKind === 'execution' && !isPatch(row)).concat(imported)
      const direct = executions.length + patches.length <= (config.directLessonLimit ?? 0) ? executions : []
      const verifiedEntries = direct.length ? all.filter(row => !direct.includes(row)) : all
      const history = await recent(session, config.recentTurns)
      const context = history.filter(text => !privateInput(text) && !declinesMemory(text) && !optedOut(text))
      const limits = config
      const localEligible = verifiedEntries.every(entry =>
        !entry.key.startsWith('global:')
        && !entry.key.startsWith('lesson:')
        && !entry.synthesis
        && (entry.kind === 'project' || entry.kind === 'decision')
        && entry.slot !== 'user.preferences')
      const localPool = config.localEvidence && localEligible
      const reviewWidth = config.evidenceCandidates
      const query = [task, ...context].join('\n')
      const semantic = config.semanticPort && verifiedEntries.length && !(localPool && config.structuredEvidence)
        ? await semanticPool(config.semanticPort, verifiedEntries, query, limits.maxCandidates, config.maxInputBytes,
          timer.signal, config.rerankPort, localPool || config.compactSemantic, reviewWidth, vectorCache,
          config.semanticModel, projects.rankCache).catch(() => {
          ctx.logger.warn('mindmem: local embedding failed, using built-in retrieval')
          return undefined
        }) : undefined
      let pool = semantic ?? await projects.candidates(query, verifiedEntries, limits.maxCandidates, prepareRecall)
      const stillCurrent = async () => {
        const peers = imported.length ? [...sources.get(cwd) ?? []] : []
        const snapshot = await projects.readTogether([cwd, ...peers], cwd)
        timer.signal.throwIfAborted()
        const currentRevs = new Set(snapshot.get(cwd)!.map(revision))
        const peerKeys = new Set(peers.flatMap(from => snapshot.get(from)!.filter(shareable).map(row => linkedKey(from, row))))
        return workspace(ctx, session) === cwd && all.every(item =>
          item.relatedProject ? peerKeys.has(item.key) : currentRevs.has(revision(item)))
      }
      if (!await stillCurrent()) return decision
      if (semantic && reviewWidth && semantic.length > limits.maxCandidates) {
        pool = await refine(query, semantic, limits.maxCandidates, config.maxInputBytes,
          (system, text) => request(ctx, session, modelSelection, system, text, limits, timer.signal)).catch(() => {
          ctx.logger.warn('mindmem: evidence review unavailable, retaining local candidates')
          return semantic.slice(0, limits.maxCandidates)
        })
        if (!await stillCurrent()) return decision
      }
      const selectable = verifiedEntries.filter(row => !row.relatedProject)
      const choice: Choice | undefined = !mayWrite && !verifiedEntries.length
        ? { slots: [], episodes: [] }
        : await reason(ctx, session, modelSelection, task, context, project(selectable), pool, { mayWrite, stillCurrent }, limits, timer.signal).catch(() => {
          ctx.logger.warn('mindmem: selector unavailable, discarding model proposals')
          return undefined
        })
      timer.signal.throwIfAborted()
      if (choice?.temporary || choice?.forgetKey) {
        const staged = pending.get(session)
        if (staged?.manual === false && (choice.temporary || choice.forgetKey === staged.fact.key)) pending.delete(session)
        const trace = traces.get(session)
        if (trace) trace.suppressed = true
      }
      if (choice?.forgetKey && own.some(row => row.key === choice.forgetKey && row.manual === false
        && !row.pinned && !row.relatedProject && row.sourceKind !== 'execution' && !row.key.startsWith('global:'))) {
        return respond('Deletion proposed only. Ask the user to confirm with memory forget ' + choice.forgetKey)
      }
      const write = mayWrite && !writeRefused.has(session) ? proposal(choice, task, local, own) : undefined
      const fact = write?.fact
      let status = ''
      if (write && Buffer.byteLength(JSON.stringify(write.fact)) <= config.maxContextBytes) {
        const valid = new Set(own.map(revision))
        const unavailable = new Set(local.map(revision).filter(id => !valid.has(id)))
        pending.set(session, { cwd, message, manual: false, route: modelSelection, ...write, sourceTask: task, unavailable })
        status = 'DSH project memory update scheduled for successful turn completion. This does not edit project files.'
      }
      if (choice?.acknowledgeOnly || (!choice && !patches.length && !direct.length && !transfer)) return status ? respond(status) : decision
      const selection = choice ?? { slots: [], episodes: [] as string[] }
      if (direct.length) selection.episodes.push(...direct.map(row => row.key))
      const sourcesList = selection.slots.flatMap(slot => slot.sources)
      const byKey = new Map(local.map(item => [item.key, item]))
      const chosenItems: MindMemEntry[] = []
      for (const key of new Set([...sourcesList, ...selection.episodes])) {
        const item = byKey.get(key)
        if (!item || (status && key === fact?.key)) continue
        chosenItems.push(item)
      }
      if (patches.length) {
        chosenItems.sort((a, b) => Number(a.sourceKind === 'execution') - Number(b.sourceKind === 'execution'))
        const count = chosenItems.filter(row => row.sourceKind !== 'execution').length
        chosenItems.splice(count, 0, ...patches)
      }
      const selectedKeys = new Set(selection.episodes)
      const methods = config.preflightLessons
        ? all.filter(row => row.sourceKind === 'execution' && (selectedKeys.has(row.key) || sourcesList.includes(row.key))) : []
      if (methods.length && !await stillCurrent()) return status ? respond(status) : decision
      const matches = methods.length ? await checkConditions(task, methods,
        (system, input) => request(ctx, session, modelSelection, system, input, limits, timer.signal)).catch(() => {
        ctx.logger.warn('mindmem: could not check execution conditions')
        return new Map<never, never>()
      }) : undefined
      timer.signal.throwIfAborted()
      const eligible = (item: MindMemEntry) => isPatch(item) || !matches || item.sourceKind !== 'execution' || matches.has(item.key)
      const selected = (await verifyAll(ctx, cwd, chosenItems.filter(eligible), timer.signal, tools, config.learnPatchFailures))
        .filter(row => !row.rejectedEdits || row.sameCheck !== false).slice(0, config.maxEvidence)
      const negatives = disputed?.size ? await verifyAll(ctx, cwd,
        own.filter(row => row.rejectedEdits && selected.some(pass => pass.historicalPatch
          && (pass.key === positiveKey(row.key) || pass.key === row.retryKey))),
        timer.signal, tools, config.learnPatchFailures) : []
      const hint = transfer?.current(await repairBridge.repairCases(cwd, timer.signal)) ? transfer.text : undefined
      const { current, related } = await liveEvidence(cwd, local, !!imported.length, timer.signal)
      selected.push(...related.filter(item => eligible(item) && selectedKeys.has(item.key)
        && imported.some(prior => revision(prior) === revision(item))).slice(0, config.maxEvidence - selected.length))
      const budget = config.maxContextBytes - Buffer.byteLength(status) - Number(Boolean(status))
      const live = new Map([...current, ...related].map(row => [revision(row), row]))
      const currentDisputes = disputed && counterexamples(negatives.filter(row => live.has(revision(row))))
      const verified = selected.flatMap(item => {
        const latest = live.get(revision(item))
        if (!latest || (item.rejectedEdits && item.staleFiles?.length) || (item.historicalPatch && latest.feedback?.needsReview)) return []
        const row = { ...item, feedback: latest.feedback }
        if (currentDisputes && isPatch(row)) {
          row.verifiedReplays = latest.verifiedReplays
          return [calibrate(task, row, currentDisputes)]
        }
        const match = matches?.get(row.key)
        return [match ? assess(row, match) : row]
      }).sort((a, b) => {
        if (patches.length) {
          const rank = (row: Evidence) => row.sourceKind !== 'execution' ? 0 : isPatch(row) ? 1 : 2
          if (rank(a) !== rank(b)) return rank(a) - rank(b)
          if (isPatch(a)) return 0
        }
        return a.time - b.time
      })
      const stale = all.some(item => {
        const latest = live.get(revision(item))
        return !latest || latest.feedback?.lastAttemptAt !== item.feedback?.lastAttemptAt
          || latest.feedback?.needsReview !== item.feedback?.needsReview
      })
      const calendarTask = config.structuredEvidence && localPool && !stale ? choice?.calendar : undefined
      const rendered = new Set<string>()
      let text = render(verified, budget, false, stale || matches ? undefined : choice, calendarTask, rendered)
      if (hint && Buffer.byteLength(text ?? '') + Buffer.byteLength(hint) + 1 <= budget) {
        text = [text, hint].filter(Boolean).join('\n')
      }
      if ((!text && !status) || timer.signal.aborted || workspace(ctx, session) !== cwd) return decision
      const trace = traces.get(session)
      if (trace && text && !trace.suppressed) {
        if (repairBridge.inspectFirst && config.calibratePatches) {
          trace.shownRepairs = new Set(verified.filter(item =>
            rendered.has(item.key) && item.patchSupport?.sameCheck && item.patchSupport.sameVersion,
          ).map(item => linkedKey(cwd, item)))
        }
        trace.recalled ??= new Map()
        for (const entry of replayTargets(task, verified, rendered)) {
          if (!trace.recalled.has(entry.key)) trace.recalled.set(entry.key, { entry, after: trace.tools.length })
        }
      }
      return respond([text, status].filter(Boolean).join('\n'))
    } catch {
      if (!lifetime.signal.aborted) ctx.logger.warn('mindmem: skipping unavailable memory selection')
      return decision
    }
  }, { prepend: true })
}
