import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Storage from '@deepseek-ai/dsh-storage'
import * as sqlite from '@deepseek-ai/dsh-storage-sqlite/src/index.ts'
import * as domains from '@deepseek-ai/dsh-storage-domain'
import { Projects, spec, type MindMemEntry } from '../src/state.ts'

it('preserves only current revisions and unexpired records across a simulated year of SQLite restarts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mindmem-year-'))
  const dayMs = 86400000
  const start = Date.UTC(2024, 0, 1)
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    for (let period = 0; period < 13; period++) {
      const ctx = new Context()
      try {
        await ctx.plugin(Storage)
        await ctx.plugin(sqlite, { path: join(dir, 'memory.sqlite') })
        await ctx.plugin(domains, { backend: 'sqlite' })
        const store = new Projects(await ctx.storageDomain.open(spec), 96, 90 * dayMs, undefined)
        const write = async (key: string, seq: number, previous?: MindMemEntry) => {
          const quote = 'revision ' + seq
          return store.change('project', key, previous, { key, seq, kind: 'project', quote, cue: quote,
            length: quote.length, start: 0, manual: true, session: 'session-' + seq, time: Date.now() })
        }
        try {
          for (let day = 30 * period; day < Math.min(366, 30 * (period + 1)); day++) {
            vi.setSystemTime(start + day * dayMs)
            const rows = await store.read('project')
            expect(await store.read('other')).toEqual([])
            const daily = rows.filter(r => r.key.startsWith('day-'))
            expect(daily.map(r => r.seq)).toEqual(Array.from({ length: Math.min(day, 90) }, (_, i) => day - i - 1))
            const current = rows.find(r => r.key === 'policy')
            if (day < 1 || day > 75) expect(current).toBeUndefined()
            else expect(current?.seq).toBe(day > 35 ? 35 : 0)
            if (day === 0 || day === 35) expect(await write('policy', day, current)).toBe(true)
            if (day === 75) {
              expect(await store.change('project', 'policy', current)).toBe(true)
              expect(await write('policy', day, current)).toBe(false)
            }
            expect(await write('day-' + day, day)).toBe(true)
          }
        } finally { await store.close() }
      } finally { await ctx.fiber.dispose() }
    }
  } finally {
    vi.useRealTimers()
    rmSync(dir, { recursive: true, force: true })
  }
}, 30000)

it('protects pinned entries from 90-day TTL expiry and 96-entry capacity eviction across restarts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mindmem-pinned-'))
  const dayMs = 86400000
  const start = Date.UTC(2024, 0, 1)
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    const dbPath = join(dir, 'memory.sqlite')
    const writeCtx = async (fn: (store: Projects) => Promise<void>) => {
      const ctx = new Context()
      try {
        await ctx.plugin(Storage)
        await ctx.plugin(sqlite, { path: dbPath })
        await ctx.plugin(domains, { backend: 'sqlite' })
        const store = new Projects(await ctx.storageDomain.open(spec), 96, 90 * dayMs, undefined)
        try {
          await fn(store)
        } finally { await store.close() }
      } finally { await ctx.fiber.dispose() }
    }
    vi.setSystemTime(start)
    await writeCtx(async (store) => {
      expect(await store.change('project', 'pinned-core', undefined, {
        key: 'pinned-core', seq: 1, kind: 'project', quote: 'core', cue: 'core',
        length: 4, start: 0, manual: true, session: 's1', time: Date.now(),
      })).toBe(true)
      const core = (await store.read('project')).find(r => r.key === 'pinned-core')!
      expect(await store.setPinned('project', 'pinned-core', core, true)).toBe(true)
    })
    await writeCtx(async (store) => {
      for (let i = 1; i <= 110; i++) {
        vi.setSystemTime(start + (95 + i) * dayMs)
        expect(await store.change('project', 'later-' + i, undefined, {
          key: 'later-' + i, seq: i, kind: 'project', quote: 'later ' + i, cue: 'later ' + i,
          length: 8, start: 0, manual: true, session: 's-' + i, time: Date.now(),
        })).toBe(true)
      }
      const rows = await store.read('project')
      expect(rows.find(r => r.key === 'pinned-core')?.pinned).toBe(true)
      expect(rows.find(r => r.key === 'later-1')).toBeUndefined()
    })
  } finally {
    vi.useRealTimers()
    rmSync(dir, { recursive: true, force: true })
  }
})

it.each([1, 2, 3])('reads version %i and only upgrades its SQLite version when a mutation commits', async oldVersion => {
  const { DatabaseSync } = await import('node:sqlite')
  const dir = mkdtempSync(join(tmpdir(), 'mindmem-upgrade-'))
  const file = join(dir, 'state.sqlite')
  const ctx = new Context()
  try {
    await ctx.plugin(Storage)
    await ctx.plugin(sqlite, { path: file })
    await ctx.plugin(domains, { backend: 'sqlite' })
    const legacy = await ctx.storageDomain.open({ ...spec, version: oldVersion, compatibleVersions: [] })
    const { fingerprint } = await import('../src/state.ts')
    await legacy.table('projects').put(fingerprint('p'), [{
      key: 'build', kind: 'project', cue: 'pnpm', time: Date.now(), length: 4, start: 0, session: 's', seq: 1,
    }])
    await legacy.close()
    const version = () => {
      const db = new DatabaseSync(file, { readOnly: true })
      try { return db.prepare("SELECT version FROM units WHERE name = 'mindmem'").get()?.version }
      finally { db.close() }
    }
    const store = new Projects(await ctx.storageDomain.open(spec), 5, 60000, undefined)
    try {
      const [row] = await store.read('p')
      expect(row?.key).toBe('build')
      expect(await store.change('p', 'build', row, {
        ...row!, manual: false, cue: 'yarn', quote: 'yarn',
      })).toBe(false)
      expect(version()).toBe(oldVersion)
      expect(await store.setPinned('p', 'build', row!, true)).toBe(true)
      expect(version()).toBe(4)
    } finally { await store.close() }
    await expect(ctx.storageDomain.open({ ...spec, version: oldVersion, compatibleVersions: [] })).rejects.toThrow()
  } finally {
    await ctx.fiber.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('prefers pins when capacity shrinks and permits explicit removal after clock rollback', async () => {
  const ctx = new Context()
  const now = Date.now()
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    await ctx.plugin(Storage)
    await ctx.plugin(sqlite, { path: ':memory:' })
    await ctx.plugin(domains, { backend: 'sqlite' })
    const domain = await ctx.storageDomain.open(spec)
    const large = new Projects(domain, 4, 60000, undefined)
    const small = new Projects(domain, 1, 60000, undefined)
    for (const key of ['a', 'b', 'c']) {
      await large.change('p', key, undefined, {
        key, kind: 'project', cue: key, quote: key, start: 0, length: 1, time: now, manual: true, seq: 1, session: key,
      })
      if (key !== 'c') await large.setPinned('p', key, (await large.read('p'))[0]!, true)
    }
    expect((await small.read('p')).map(x => x.key)).toEqual(['b', 'a'])
    const latest = await small.forManagement('p', 'c')
    expect(await small.setPinned('p', 'c', latest!, true)).toBe(false)
    vi.setSystemTime(now - 5000)
    expect(await small.read('p')).toEqual([])
    const future = await small.forManagement('p', 'a')
    expect(await small.change('p', 'a', future)).toBe(true)
    vi.setSystemTime(now)
    expect((await small.read('p')).map(x => x.key)).toEqual(['b'])
    await small.close()
  } finally {
    vi.useRealTimers()
    await ctx.fiber.dispose()
  }
})

it('orders delayed reuse reports by event time and ignores replaced or deleted lessons', async () => {
  const ctx = new Context()
  try {
    await ctx.plugin(Storage)
    await ctx.plugin(sqlite, { path: ':memory:' })
    await ctx.plugin(domains, { backend: 'sqlite' })
    const store = new Projects(await ctx.storageDomain.open(spec), 96, 86400000, undefined)
    try {
      const key = 'lesson:ci'
      const value = {
        key, seq: 4, kind: 'lesson' as const, cue: 'run CI', quote: 'test', start: 0, length: 4,
        session: 's', time: Date.now(), manual: false, sourceKind: 'execution' as const,
        evidence: [{ seq: 3, type: 'tool/result' as const, time: Date.now(), digest: 'a'.repeat(64) }],
      }
      expect(await store.change('project', key, undefined, value)).toBe(true)
      const [seen] = await store.read('project')
      await store.feedback('project', seen!, true, 30)
      await store.feedback('project', seen!, false, 20)
      expect((await store.read('project'))[0]?.feedback).toEqual({
        successCount: 1, failureCount: 1, lastAttemptAt: 30, lastVerifiedAt: 30, needsReview: false,
      })
      expect(await store.change('project', key, seen, { ...value, seq: 8, quote: 'lint' })).toBe(true)
      await store.feedback('project', seen!, false, 40)
      const [replacement] = await store.read('project')
      expect(replacement!.feedback).toBeUndefined()
      expect(await store.change('project', key, replacement)).toBe(true)
      await store.feedback('project', replacement!, true, 50)
      expect(await store.read('project')).toEqual([])
    } finally { await store.close() }
  } finally { await ctx.fiber.dispose() }
})

it('does not convert legacy unclassified feedback into checked patch outcomes', async () => {
  const { calibrate } = await import('../src/patch.ts')
  const { fingerprint } = await import('../src/state.ts')
  const ctx = new Context()
  try {
    await ctx.plugin(Storage)
    await ctx.plugin(sqlite, { path: ':memory:' })
    await ctx.plugin(domains, { backend: 'sqlite' })
    const task = 'Trim parser.py'
    const key = 'lesson:patch-' + fingerprint(task).slice(0, 24) + '-' + 'a'.repeat(32)
    const legacy = await ctx.storageDomain.open({ ...spec, version: 3, compatibleVersions: [] })
    const row: MindMemEntry = {
      key, kind: 'lesson', cue: 'parser.py', sourceKind: 'execution', start: 0, length: 4,
      manual: false, session: 's', seq: 4, time: Date.now(),
      evidence: [{ seq: 3, type: 'tool/result', time: Date.now(), digest: 'a'.repeat(64) }],
      feedback: { successCount: 1, failureCount: 1, lastAttemptAt: 15, lastVerifiedAt: 15, needsReview: false },
    }
    await legacy.table('projects').put('lesson:' + fingerprint('project'), [row])
    await legacy.close()
    const store = new Projects(await ctx.storageDomain.open(spec), 96, 86400000, undefined)
    try {
      const read = async () => calibrate(task, { ...(await store.read('project'))[0]!, quote: 'Done',
        historicalPatch: { file: 'parser.py', patch: { first: 2, last: 2, replacement: '    return value.strip()' } } })
      expect((await read()).patchSupport).toMatchObject({ passes: 1, failures: 0 })
      expect((await read()).feedback).toBeUndefined()
      await store.feedback('project', row, true, 20, true)
      expect((await read()).patchSupport).toMatchObject({ passes: 2, failures: 0 })
      await store.feedback('project', row, false, 30)
      await store.feedback('project', row, true, 40, true)
      expect((await read()).patchSupport).toMatchObject({ passes: 3, failures: 0 })
    } finally { await store.close() }
  } finally { await ctx.fiber.dispose() }
})

it('reuses only the index of the current verified inputs and always returns current objects', async () => {
  const { prepareRecall, prepareSearch } = await import('../src/retrieval.ts')
  const ctx = new Context()
  try {
    await ctx.plugin(Storage)
    await ctx.plugin(sqlite, { path: ':memory:' })
    await ctx.plugin(domains, { backend: 'sqlite' })
    const store = new Projects(await ctx.storageDomain.open(spec), 96, 86400000, undefined)
    const segment = vi.spyOn(Intl.Segmenter.prototype, 'segment')
    try {
      const rows = Array.from({ length: 16 }, (_, i) => ({
        key: 'build' + i, seq: i, kind: 'project' as const, time: 1, start: 0, length: 8,
        cue: 'tool' + i, session: 's' + i, quote: 'release' + i, pinned: false,
      }))
      await store.candidates('release1', rows, 3, prepareRecall)
      const fresh = rows.map(row => ({ ...row, pinned: true }))
      segment.mockClear()
      const linked = await store.candidates('release9', fresh, 3, prepareRecall)
      expect(linked[0]).toBe(fresh[9])
      expect(segment.mock.calls.map(call => call[0])).toEqual(['release9'])
      await store.candidates('tool1', rows, 2)
      segment.mockClear()
      expect((await store.candidates('tool8', fresh, 1))[0]).toBe(fresh[8])
      expect(segment.mock.calls.map(call => call[0])).toEqual(['tool8'])
      fresh[9]!.session = fresh[12]!.session
      expect((await store.candidates('release9', fresh, 2, prepareRecall))[1]).toBe(fresh[12])
      fresh[9]!.quote = 'new convention'
      fresh[8]!.cue = 'compile'
      fresh.reverse()
      for (const source of [fresh, fresh.slice(1, 8), []]) {
        for (const prepare of [prepareSearch, prepareRecall]) {
          const query = 'release9 compile convention'
          expect(await store.candidates(query, source, 6, prepare)).toEqual(prepare(source)(query, undefined, 6))
        }
      }
    } finally {
      segment.mockRestore()
      await store.close()
    }
  } finally { await ctx.fiber.dispose() }
})
