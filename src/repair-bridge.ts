/** Optional regression-checker and patch-reuse bridge for DSH MindMem. */
import type { Context } from '@deepseek-ai/cordis'
import type { ModelSelection } from '@deepseek-ai/dsh-agent'
import type { Session } from '@deepseek-ai/dsh-session'
import { deadline } from '@deepseek-ai/dsh-timeout'
import type { InspectionProfile } from './checker.ts'
import type { Config } from './config.ts'
import { declinesMemory, privateInput } from './intake.ts'
import { chooseRetention, patchCandidates } from './patch.ts'
import { patchReplay, shouldReflectTurn, type TurnTrace } from './post-turn.ts'
import { request } from './reasoner.ts'
import { revision } from './slots.ts'
import { fingerprint, isPatch, Projects, sensitive, type MindMemEntry } from './state.ts'
import { readCheckerSource, verify, verifyAll, type CheckerSource, type Verified } from './verify.ts'
import { digest, loadProfile, source as checkedSource } from '../plugins/mindmem/check.ts'
import { optedOut } from '../plugins/mindmem/intent.ts'
import { failedCheck, failureFacts, generalize, citations, type RepairCase, type TargetEvidence } from '../plugins/mindmem/transfer.ts'

export function linkedKey(from: string, row: MindMemEntry) {
  return 'lesson:linked-' + fingerprint(from + ':' + revision(row)).slice(0, 32)
}

export function shareable(row: MindMemEntry) {
  return row.sourceKind === 'execution' && !isPatch(row) && row.manual === false && !row.feedback?.needsReview
}

export function asEntry(session: Session, patch: Awaited<ReturnType<typeof patchCandidates>>[number]) {
  return {
    ...patch.fact, session: session.id, seq: patch.seq, time: patch.time, start: patch.start, length: patch.length, manual: false,
  }
}

export function createRepairBridge(opts: {
  ctx: Context
  config: Config
  projects: Projects
  tools: string[]
  sources: Map<string, Set<string>>
  traces: WeakMap<Session, TurnTrace>
  writeRefused: WeakSet<Session>
  lifetime: AbortController
  workspace: (ctx: Context, session: Session) => string | undefined
  trackJob: (session: Session, job: Promise<void>) => void
}) {
  const { ctx, config, projects, tools, sources, traces, writeRefused, lifetime, workspace, trackJob } = opts
  const decisions = new WeakMap<TurnTrace, { seq: number; keep: Set<string> }>()
  const inspectFirst = Boolean(config.synthesizeRepairs && tools.includes('mindmem_check'))

  const repairCases = async (cwd: string, signal: AbortSignal, inspection?: InspectionProfile): Promise<RepairCase[]> => {
    const checkedTarget = () => {
      if (!inspection) return
      const { check, content } = inspection
      const profile = loadProfile(inspection.path, cwd)
      if (digest(JSON.stringify(profile)) !== check || digest(checkedSource(profile)) !== content) {
        throw Error('Inspected file or settings changed')
      }
      return { check, content, file: profile.file, links: profile.learnFrom ?? [] }
    }
    const local = checkedTarget()
    const peers = new Map((local?.links ?? []).map(link => [link.root, { link, peer: readCheckerSource(link) }]))
    const roots = [...new Set([cwd, ...sources.get(cwd) ?? [], ...peers.keys()])]
    const groups: { from: string; rows: (Verified & { differentVersion?: true })[]; peer?: CheckerSource }[] = []
    for (const from of roots) {
      const linked = peers.get(from)
      if (linked && !linked.peer) continue
      const rows = (await projects.read(from)).filter(isPatch).slice(0, config.maxCandidates)
      // During a live local inspection, the file may have changed since an unsuccessful repair.
      // Only the configured checker's authenticated interpretation can cross that version change.
      const different = new Set(from === cwd && local ? rows.filter(row => row.fileRefs?.length === 1
        && row.fileRefs[0]!.path === local.file && row.fileRefs[0]!.digest !== local.content) : [])
      const verified = await verifyAll(ctx, from, rows.filter(row => !different.has(row)), signal, tools, true, linked?.peer)
      const history = different.size ? await verifyAll(ctx, from, [...different], signal, tools, true, local) : []
      groups.push({ from, rows: [...verified, ...history.map(row => ({ ...row, differentVersion: true as const }))], peer: linked?.peer })
    }
    const snapshot = await projects.readTogether(roots)
    if (local) checkedTarget()
    const byRoot = groups.map(({ from, rows, peer }) => {
      if (peer) {
        const live = readCheckerSource(peers.get(from)!.link)
        if (live?.check !== peer.check || live.content !== peer.content) return []
      }
      const current = new Set(snapshot.get(from)!.filter(r => !r.feedback?.needsReview).map(revision))
      const valid = rows.filter(row => !row.staleFiles?.length && !row.feedback?.needsReview
        && row.manual === false && current.has(revision(row)))
      // A failed attempt is transferable after application only with a retained pass on the same original.
      const originals = new Set(valid.filter(r => r.appliedCandidate && r.historicalPatch).map(r => r.fileRefs![0]!.digest))
      if (peer) originals.add(peer.content)
      return valid.flatMap(row => {
        if (!row.patchReview || (peer && !originals.has(row.fileRefs![0]!.digest))) return []
        const { basis, hypothesis } = row.patchReview
        const baseline = row.sameCheck && row.fileRefs?.length === 1
          ? fingerprint(JSON.stringify([from, row.session, row.seq, row.fileRefs[0]])) : undefined
        return [{ ref: linkedKey(from, row), baseline, differentVersion: row.differentVersion, passed: !!row.historicalPatch,
          failedCheck: !row.sameCheck || row.differentVersion ? undefined : row.historicalPatch
            ? failedCheck(basis, basis.stage === 'rejected' ? 'priorRejection' : 'original')
            : failedCheck(row.rejectedEdits?.[0]?.observedFailure, 'candidate'),
          failedRetry: row.sameCheck ? failedCheck(row.rejectedEdits?.[1]?.observedFailure, 'candidate') : undefined,
          rejected: row.differentVersion ? failureFacts(row.rejectedEdits?.[0]?.observedFailure) : undefined,
          exception: row.rejectedEdits?.[0]?.observedFailure?.exception ?? basis.exception,
          wrongAssumption: hypothesis.wrongAssumption, appliesWhen: hypothesis.appliesWhen }]
      })
    })
    const cases: RepairCase[] = []
    for (let i = 0; byRoot.some(group => i < group.length); i++) {
      for (const group of byRoot) {
        if (group[i]) cases.push(group[i]!)
        if (cases.length === config.maxCandidates) return cases
      }
    }
    return cases
  }

  const synthesizeFor = async (
    session: Session, cwd: string, route: ModelSelection, task: string,
    signal: AbortSignal, target?: TargetEvidence, inspection?: InspectionProfile,
  ) => {
    using timer = target ? undefined : deadline(signal, Math.max(1, Math.floor(config.timeoutMs / 3)), 'MINDMEM_TIMEOUT')
    const budget = timer?.signal ?? signal
    const cases = await repairCases(cwd, budget, inspection)
    const shown = target && traces.get(session)?.shownRepairs
    if (shown && cases.every(item => !item.differentVersion && shown.has(item.ref))) return
    return await generalize(task, cases,
      (system, input) => request(ctx, session, route, system, input, config, budget),
      text => !sensitive(text) && !privateInput(text) && !declinesMemory(text) && !optedOut(text), target)
  }

  if (inspectFirst) {
    const inspected = new WeakMap<TurnTrace, 'original' | 'rejected'>()
    ctx.on('mindmem/inspection', async (session, target, signal, inspection) => {
      const trace = traces.get(session)
      if (!trace) return
      const previous = inspected.get(trace)
      if (previous === 'rejected' || (previous && !target.rejected)) return
      const active = () => traces.get(session) === trace && !trace.suppressed && !trace.patchTaskChanged
        && !writeRefused.has(session) && workspace(ctx, session) === trace.cwd
      if (!active() || !citations(target).length) return
      inspected.set(trace, target.rejected ? 'rejected' : 'original')
      using timer = deadline(AbortSignal.any([signal, lifetime.signal]), config.timeoutMs, 'MINDMEM_TIMEOUT')
      try {
        const hint = await synthesizeFor(session, trace.cwd, trace.route, trace.userPrompt, timer.signal, target, inspection)
        if (!hint || Buffer.byteLength(hint.text) > config.maxContextBytes) return
        const live = await repairCases(trace.cwd, timer.signal, inspection)
        if (!timer.signal.aborted && active() && hint.current(live)) return hint.text
      } catch {
        if (!timer.signal.aborted) ctx.logger.warn('mindmem: repair advice unavailable during inspection')
        return
      }
    })
  }

  if (config.reviewPatchRetention) {
    ctx.on('agent/turn-stopping', async ({ agent, turn, signal }) => {
      const { session } = agent
      const trace = traces.get(session)
      if (!trace || trace.turn !== turn || !trace.assistant || trace.patchTaskChanged || writeRefused.has(session)
        || workspace(ctx, session) !== trace.cwd || !shouldReflectTurn(trace, 'completed')) return
      const seq = trace.assistant.seq
      using timer = deadline(AbortSignal.any([signal, lifetime.signal]), config.timeoutMs, 'MINDMEM_TIMEOUT')
      try {
        const candidates = await patchCandidates(trace)
        if (!candidates.length) return
        const verified = async () => {
          const records = candidates.map(patch => ({ ...asEntry(session, patch), digest: fingerprint(patch.fact.quote) }))
          const rows = await verifyAll(ctx, trace.cwd, records, timer.signal, tools, config.learnPatchFailures)
          return rows.filter(row => !row.staleFiles?.length && row.sameCheck !== false)
        }
        const rows = await verified()
        if (timer.signal.aborted || workspace(ctx, session) !== trace.cwd) return
        const selected = await chooseRetention(trace.userPrompt, rows,
          (system, input) => request(ctx, session, trace.route, system, input, config, timer.signal))
        if (!selected.size) return
        const live = await verified()
        if (!timer.signal.aborted && session === agent.session && workspace(ctx, session) === trace.cwd) {
          decisions.set(trace, { seq, keep: new Set(live.filter(row => selected.has(row.key)).map(row => row.key)) })
        }
      } catch {
        if (!timer.signal.aborted) ctx.logger.warn('mindmem: checker memory decision unavailable')
      }
    })
  }

  async function publishCheckedPatches(session: Session, trace: TurnTrace, entries: MindMemEntry[], signal: AbortSignal) {
    if (trace.patchTaskChanged) return
    const retained = decisions.get(trace)
    if (config.reviewPatchRetention && (!retained || retained.seq !== trace.assistant?.seq)) return
    for (const patch of await patchCandidates(trace)) {
      if (retained && !retained.keep.has(patch.fact.key)) continue
      const payload = asEntry(session, patch)
      signal.throwIfAborted()
      if (workspace(ctx, session) === trace.cwd && Buffer.byteLength(JSON.stringify(payload)) <= config.maxContextBytes) {
        const prior = entries.find(item => item.key === payload.key)
        if (trace.patchRevisions?.get(payload.key) !== (prior && revision(prior))) continue
        if (prior && (!isPatch(prior) || prior.manual !== false)) continue
        const verifiedAt = patch.fact.evidence[1]!.time
        const valid = prior && await verify(ctx, trace.cwd, prior, signal, tools, config.learnPatchFailures)
        signal.throwIfAborted()
        if (workspace(ctx, session) !== trace.cwd) return
        if (!valid) {
          await projects.change(trace.cwd, payload.key, prior, payload, undefined, verifiedAt)
        } else if (valid.feedback?.needsReview) {
          await projects.feedback(trace.cwd, valid, true, verifiedAt, true)
        } else if (patch.reviewed && !valid.patchReview && !valid.staleFiles?.length) {
          await projects.change(trace.cwd, payload.key, prior, payload, undefined, { enrichAt: verifiedAt })
        }
      }
    }
  }

  return {
    inspectFirst,
    repairCases,
    synthesizeFor,
    publishCheckedPatches,
    recordPatchFeedback(session: Session, trace: TurnTrace, entry: Verified, after: number) {
      const updated = patchReplay(trace, { entry, after }, !!config.calibratePatches).then(replay => {
        if (replay && workspace(ctx, session) === trace.cwd) {
          return projects.feedback(trace.cwd, entry, !replay.isError, replay.time, !!(replay.confirmed || replay.rejection))
        }
      }).catch(() => { ctx.logger.warn('mindmem: could not record patch feedback') })
      trackJob(session, updated)
      return updated
    },
  }
}
