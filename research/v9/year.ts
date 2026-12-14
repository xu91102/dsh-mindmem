/** Explicit, matched write/read workload. Elapsed days are simulated. No generation or inference. */
import { createHash } from 'node:crypto'

export const dayMs = 86400000
const hash = (text: string) => createHash('sha256').update(text).digest('hex')
interface Store {
  put(project: string, key: string, quote: string): Promise<void>
  remove(project: string, key: string): Promise<void>
  digests(project: string): Promise<string[]>
  close(): Promise<void>
}

export async function simulatedYear(open: () => Promise<Store>, advance: (day: number) => void) {
  const totals = { days: 365, projects: 10, reopens: 12, checks: 0, exact: 0, lostOriginal: 0,
    staleAfterCorrection: 0, visibleAfterRemoval: 0, foreign: 0 }
  for (let period = 0; period <= totals.reopens; period++) {
    const day = Math.floor(period * totals.days / totals.reopens)
    advance(day)
    const store = await open()
    try {
      for (let i = 0; i < totals.projects; i++) {
        const project = 'workspace' + i
        const old = project + ' ships through Lisbon.'
        const current = project + ' ships through Kyoto.'
        const anchor = project + ' uses a monthly review.'
        const retired = project + ' archives in Dublin.'
        if (!period) {
          await store.put(project, 'rule', old)
          await store.put(project, 'routine', anchor)
          await store.put(project, 'archive', retired)
        }
        if (period === 3) await store.put(project, 'rule', current)
        if (period === 6) await store.remove(project, 'archive')
        const rows = await store.digests(project)
        const allowed = [anchor, old, current, retired].map(hash)
        const required = [anchor, period >= 3 ? current : old, ...(period >= 6 ? [] : [retired])].map(hash)
        totals.checks++
        if (rows.length === required.length && required.every(d => rows.includes(d))) totals.exact++
        if (!rows.includes(hash(anchor))) totals.lostOriginal++
        if (period >= 3 && rows.includes(hash(old))) totals.staleAfterCorrection++
        if (period >= 6 && rows.includes(hash(retired))) totals.visibleAfterRemoval++
        if (rows.some(d => !allowed.includes(d))) totals.foreign++
      }
    } finally { await store.close() }
  }
  return totals
}
