/** Read-only project memory audit and Markdown/JSON export (zero npm dependencies). */
import { lstatSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { ClientMemoryConfig } from './config.ts'
import { RETENTION_MS } from './core/policy.ts'
import { hash, read, readArchived, storeDir, withStaleFiles, type Client, type Note } from './store.ts'

export type StoreTarget = Client | 'shared'
export interface AuditedNote {
  store: StoreTarget
  key: string
  quote: string
  saved: string
  pinned: boolean
  archived: boolean
  learned: boolean
  fileRefs?: { path: string; digest: string }[]
  staleFiles?: string[]
}

const VALID_STORES: readonly StoreTarget[] = ['shared', 'claude', 'codex', 'cursor']

export function parseStoreTarget(value: string | undefined): StoreTarget | undefined {
  return (VALID_STORES as readonly string[]).includes(value ?? '') ? (value as StoreTarget) : undefined
}

function resolveTargets(cfg: ClientMemoryConfig | undefined, explicit?: StoreTarget): StoreTarget[] {
  if (explicit) return [explicit]
  const shared = cfg?.sharedStore ?? process.env.MINDMEM_SHARED_STORE === '1'
  return shared ? ['shared'] : [...VALID_STORES]
}

function inspectTarget(cwd: string, target: StoreTarget, now: number): { paused: boolean; rows: AuditedNote[] } {
  const file = join(storeDir(), target + '.sqlite')
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat || !stat.isFile() || stat.isSymbolicLink()) return { paused: false, rows: [] }
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    const project = hash(cwd)
    const hasNotes = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='notes'").get())
    if (!hasNotes) return { paused: false, rows: [] }
    const hasPaused = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='paused'").get())
    const paused = hasPaused && Boolean(db.prepare('SELECT 1 FROM paused WHERE project = ?').get(project))
    if (paused) return { paused, rows: [] }
    const active = read(db, project, now)
    const activeKeys = new Set(active.map(r => r.key))
    const archived = readArchived(db, project, now).filter(r => !activeKeys.has(r.key))
    const withStale = withStaleFiles(cwd, [...active, ...archived])
    const rows: AuditedNote[] = withStale.map((note: Note & { staleFiles?: string[] }) => ({
      store: target,
      key: note.key,
      quote: note.quote,
      saved: new Date(note.time).toISOString(),
      pinned: Boolean(note.pinned),
      archived: Boolean(note.archived),
      learned: note.session.startsWith('auto:'),
      ...(note.fileRefs?.length ? { fileRefs: note.fileRefs } : {}),
      ...(note.staleFiles?.length ? { staleFiles: note.staleFiles } : {}),
    }))
    return { paused, rows }
  } finally {
    db.close()
  }
}

export function collectAudit(cwd: string, cfg: ClientMemoryConfig | undefined, explicit?: StoreTarget) {
  const now = Date.now()
  const targets = resolveTargets(cfg, explicit)
  const stores: { store: StoreTarget; paused: boolean; active: number; pinned: number; stale: number; archived: number }[] = []
  const notes: AuditedNote[] = []
  for (const target of targets) {
    const { paused, rows } = inspectTarget(cwd, target, now)
    if (!rows.length && !paused && !explicit) continue
    stores.push({
      store: target,
      paused,
      active: rows.filter(r => !r.archived).length,
      pinned: rows.filter(r => r.pinned).length,
      stale: rows.filter(r => Boolean(r.staleFiles?.length)).length,
      archived: rows.filter(r => r.archived).length,
    })
    notes.push(...rows)
  }
  return {
    cwd,
    retentionDays: Math.round(RETENTION_MS / 86400000),
    summary: {
      stores: stores.length,
      active: notes.filter(r => !r.archived).length,
      pinned: notes.filter(r => r.pinned).length,
      stale: notes.filter(r => Boolean(r.staleFiles?.length)).length,
      archived: notes.filter(r => r.archived).length,
    },
    stores,
    notes,
  }
}

export function formatAudit(cwd: string, cfg: ClientMemoryConfig | undefined, options: { json?: boolean; client?: StoreTarget }): string {
  const report = collectAudit(cwd, cfg, options.client)
  if (options.json) return JSON.stringify(report, null, 2)
  const lines = [
    `MindMem audit for ${cwd}`,
    `Active: ${report.summary.active} | Pinned: ${report.summary.pinned} | Stale: ${report.summary.stale} | Archived: ${report.summary.archived}`,
  ]
  if (report.stores.length) {
    lines.push('Stores: ' + report.stores.map(s => `${s.store}${s.paused ? ' (paused)' : ''}: ${s.active} active, ${s.archived} archived`).join('; '))
  }
  if (!report.notes.length) {
    lines.push('No saved project notes found.')
    return lines.join('\n')
  }
  for (const note of report.notes) {
    const flags = [
      note.store,
      note.pinned ? 'pinned' : undefined,
      note.archived ? 'archived' : undefined,
      note.learned ? 'auto' : 'manual',
      note.staleFiles?.length ? `stale:${note.staleFiles.join(',')}` : undefined,
    ].filter(Boolean).join(', ')
    lines.push(`- ${note.key} [${flags}]: ${note.quote}`)
  }
  return lines.join('\n')
}

export function formatExport(
  cwd: string,
  cfg: ClientMemoryConfig | undefined,
  options: { format: 'md' | 'json'; pinnedOnly?: boolean; client?: StoreTarget },
): string {
  const report = collectAudit(cwd, cfg, options.client)
  const rules = report.notes.filter(n => !n.archived && (!options.pinnedOnly || n.pinned))
  if (options.format === 'json') {
    return JSON.stringify({
      cwd,
      scope: options.pinnedOnly ? 'pinned' : 'active',
      count: rules.length,
      rules,
    }, null, 2)
  }
  const lines = [
    '# MindMem Project Rules',
    '',
    `- Project: \`${cwd}\``,
    `- Scope: ${options.pinnedOnly ? 'pinned notes only' : 'active notes'}`,
    `- Count: ${rules.length}`,
    '',
  ]
  if (!rules.length) {
    lines.push('_No matching active rules._')
    return lines.join('\n')
  }
  for (const rule of rules) {
    const tags = [rule.pinned ? 'pinned' : undefined, rule.staleFiles?.length ? `stale: ${rule.staleFiles.join(', ')}` : undefined]
      .filter(Boolean).join(' · ')
    lines.push(`- **\`${rule.key}\`** (${rule.store}${tags ? `, ${tags}` : ''}): ${rule.quote}`)
  }
  return lines.join('\n')
}
