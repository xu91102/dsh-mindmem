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

it.each([1, 2, 3, 4])('reads version %i and only upgrades its SQLite version when a mutation commits', async oldVersion => {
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
      expect(version()).toBe(5)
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

it('stores 512-dim vectors outside projects rows, reads legacy v4 vectors, and manages archiveEvicted', async () => {
  const { fingerprint } = await import('../src/state.ts')
  const { revision } = await import('../src/slots.ts')
  const ctx = new Context()
  const vec = Array.from({ length: 512 }, (_, i) => i === 0 ? 1 : 0)
  const encoder = { encode: async (text: string) => text.includes('pnpm') ? vec : vec.map((v, i) => i === 1 ? 1 : 0), close: async () => {} }
  try {
    await ctx.plugin(Storage)
    await ctx.plugin(sqlite, { path: ':memory:' })
    await ctx.plugin(domains, { backend: 'sqlite' })
    const domain = await ctx.storageDomain.open(spec)
    const store = new Projects(domain, 2, 86400000, encoder, true)
    try {
      const now = Date.now()
      expect(await store.change('proj', 'one', undefined, {
        key: 'one', kind: 'project', cue: 'pnpm', quote: 'Use pnpm', manual: true, session: 's', seq: 1, time: now - 300, start: 0, length: 8,
      })).toBe(true)
      const storedRows = domain.table('projects').get(fingerprint('proj'))!
      expect(storedRows[0]?.vector).toBeUndefined()
      expect(domain.table('vectors').get(revision(storedRows[0]!))).toEqual(vec)

      // Evict 'one' into cold archive by writing two newer entries
      expect(await store.change('proj', 'two', undefined, {
        key: 'two', kind: 'project', cue: 'two', quote: 'Two', manual: true, session: 's', seq: 2, time: now - 200, start: 0, length: 3,
      })).toBe(true)
      expect(await store.change('proj', 'three', undefined, {
        key: 'three', kind: 'project', cue: 'three', quote: 'Three', manual: true, session: 's', seq: 3, time: now - 100, start: 0, length: 5,
      })).toBe(true)
      const archived = await store.readArchive('proj')
      expect(archived.map(r => r.key)).toEqual(['one'])
      // Vector for archived row stays alive and hydrates candidates cleanly
      expect(domain.table('vectors').get(revision(archived[0]!))).toEqual(vec)
      const ranked = await store.candidates('pnpm', [storedRows[0]!, ...await store.read('proj')], 1)
      expect(ranked[0]?.key).toBe('one')

      // Delete archived entry -> cleans both archive and orphaned vector
      const archPrev = await store.forManagement('proj', 'one')
      expect(archPrev?.key).toBe('one')
      expect(await store.change('proj', 'one', archPrev)).toBe(true)
      expect(await store.readArchive('proj')).toEqual([])
      expect(domain.table('vectors').get(revision(archPrev!))).toBeUndefined()

      // A same-key correction must target the exact archived version.
      expect(await store.change('proj-relearn', 'auto-k', undefined, {
        key: 'auto-k', kind: 'project', cue: 'auto', quote: 'Auto 1', manual: false, session: 's', seq: 1, time: now - 50, start: 0, length: 6,
      })).toBe(true)
      expect(await store.change('proj-relearn', 'fill-a', undefined, {
        key: 'fill-a', kind: 'project', cue: 'filla', quote: 'Fill A', manual: false, session: 's', seq: 2, time: now - 40, start: 0, length: 6,
      })).toBe(true)
      expect(await store.change('proj-relearn', 'fill-b', undefined, {
        key: 'fill-b', kind: 'project', cue: 'fillb', quote: 'Fill B', manual: false, session: 's', seq: 3, time: now - 30, start: 0, length: 6,
      })).toBe(true)
      expect((await store.readArchive('proj-relearn')).map(r => r.key)).toEqual(['auto-k'])
      const [oldAuto] = await store.readArchive('proj-relearn')
      expect(await store.change('proj-relearn', 'auto-k', undefined, {
        ...oldAuto!, manual: false, quote: 'Unreviewed overwrite', seq: 4,
      })).toBe(false)
      expect(await store.change('proj-relearn', 'auto-k', oldAuto, {
        key: 'auto-k', kind: 'project', cue: 'auto2', quote: 'Auto refreshed', manual: false, session: 's', seq: 4, time: now - 20, start: 0, length: 14,
      })).toBe(true)
      expect((await store.read('proj-relearn')).some(r => r.key === 'auto-k')).toBe(true)
      expect((await store.readArchive('proj-relearn')).some(r => r.key === 'auto-k')).toBe(false)

      // Evicted manual entry stays protected against auto overwrite
      expect(await store.change('proj', 'man-k', undefined, {
        key: 'man-k', kind: 'project', cue: 'man', quote: 'Manual 1', manual: true, session: 's', seq: 5, time: now - 40, start: 0, length: 8,
      })).toBe(true)
      expect(await store.change('proj', 'fill-1', undefined, {
        key: 'fill-1', kind: 'project', cue: 'fill1', quote: 'Fill 1', manual: true, session: 's', seq: 6, time: now - 30, start: 0, length: 6,
      })).toBe(true)
      expect((await store.readArchive('proj')).map(r => r.key)).toEqual(['three', 'two'])
      expect(await store.change('proj', 'three', undefined, {
        key: 'three', kind: 'project', cue: 'three2', quote: 'Overwrite blocked', manual: false, session: 's', seq: 7, time: now - 10, start: 0, length: 17,
      })).toBe(false)
    } finally { await store.close() }
  } finally { await ctx.fiber.dispose() }
})

it('reads genuine v4 inline-vector SQLite records from v5 Projects and cleans vectors on setPinned expiry', async () => {
  const { fingerprint } = await import('../src/state.ts')
  const { revision } = await import('../src/slots.ts')
  const dir = mkdtempSync(join(tmpdir(), 'mindmem-v4-'))
  const dbPath = join(dir, 'memory.sqlite')
  const vecA = Array.from({ length: 512 }, (_, i) => i === 0 ? 1 : 0)
  const vecB = Array.from({ length: 512 }, (_, i) => i === 1 ? 1 : 0)
  const encoder = { encode: async (text: string) => text.includes('pnpm') ? vecA : vecB, close: async () => {} }
  const v4Spec = domains.defineDomain({
    name: 'mindmem', version: 4, compatibleVersions: [], layout: 'per-record',
    tables: { projects: spec.tables.projects },
  })
  const base = 1_700_000_000_000
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    vi.setSystemTime(base)
    const legacyA: MindMemEntry = {
      key: 'v4-hit', kind: 'project', cue: 'misc', manual: true, vector: vecA,
      session: 's1', seq: 1, time: base - 30000, start: 0, length: 6,
    }
    const legacyB: MindMemEntry = {
      key: 'v4-other', kind: 'project', cue: 'other', manual: true, vector: vecB,
      session: 's1', seq: 2, time: base - 1000, start: 0, length: 8,
    }
    const ctxV4 = new Context()
    try {
      await ctxV4.plugin(Storage)
      await ctxV4.plugin(sqlite, { path: dbPath })
      await ctxV4.plugin(domains, { backend: 'sqlite' })
      const domV4 = await ctxV4.storageDomain.open(v4Spec)
      await domV4.table('projects').put(fingerprint('legacy'), [legacyB, legacyA])
    } finally { await ctxV4.fiber.dispose() }

    const ctxV5 = new Context()
    try {
      await ctxV5.plugin(Storage)
      await ctxV5.plugin(sqlite, { path: dbPath })
      await ctxV5.plugin(domains, { backend: 'sqlite' })
      const domV5 = await ctxV5.storageDomain.open(spec)
      const store = new Projects(domV5, 10, 50000, encoder, false)
      try {
        expect(domV5.table('vectors').get(revision(legacyA))).toBeUndefined()
        const rows = await store.read('legacy')
        expect(rows.map(r => r.key)).toEqual(['v4-other', 'v4-hit'])
        // Ranking uses legacy v4 inline vectors even though vectors table has no rows for them
        const ranked = await store.candidates('pnpm', rows, 1)
        expect(ranked[0]?.key).toBe('v4-hit')

        // Seed a fresh v5 vector row near expiry, advance clock, and verify setPinned cleans its dropped vector
        const expRow = {
          key: 'expiring', kind: 'project' as const, cue: 'old', quote: 'old quote', manual: true,
          session: 's2', seq: 1, time: base - 40000, start: 0, length: 9,
        }
        const liveRow = {
          key: 'keeper', kind: 'project' as const, cue: 'keep', quote: 'keep quote', manual: true,
          session: 's2', seq: 2, time: base - 500, start: 0, length: 10,
        }
        expect(await store.change('proj', 'expiring', undefined, expRow)).toBe(true)
        expect(await store.change('proj', 'keeper', undefined, liveRow)).toBe(true)
        const [savedKeeper, savedExpiring] = await store.read('proj')
        expect(savedKeeper?.key).toBe('keeper')
        expect(savedExpiring?.key).toBe('expiring')
        expect(domV5.table('vectors').get(revision(savedExpiring!))).toBeDefined()

        vi.setSystemTime(base + 20000)
        expect(await store.setPinned('proj', 'keeper', savedKeeper!, true)).toBe(true)
        expect(domV5.table('vectors').get(revision(savedExpiring!))).toBeUndefined()
      } finally { await store.close() }
    } finally { await ctxV5.fiber.dispose() }
  } finally {
    vi.useRealTimers()
    rmSync(dir, { recursive: true, force: true })
  }
})

async function archiveFixture(path = ':memory:') {
  const ctx = new Context()
  await ctx.plugin(Storage)
  await ctx.plugin(sqlite, { path })
  await ctx.plugin(domains, { backend: 'sqlite' })
  const domain = await ctx.storageDomain.open(spec)
  const encoder = { encode: async () => Array<number>(512).fill(0), close: async () => {} }
  const open = (archive = true) => new Projects(domain, 1, 86400000, encoder, archive)
  const store = open()
  let seq = 0
  const save = (target: Projects, key: string, quote: string) => target.change('p', key,
    undefined, { key, kind: 'project', cue: quote, quote, manual: true, session: 's', seq: ++seq,
      time: Date.now(), start: 0, length: quote.length })
  return { ctx, domain, open, store, save }
}

it('forgets archived keys and retires their vectors even while archive recall is off', async () => {
  const { ctx, domain, open, store, save } = await archiveFixture()
  try {
    await save(store, 'a', 'old')
    await save(store, 'b', 'second')
    await save(store, 'c', 'third')
    const disabled = open(false)
    expect(await disabled.readArchive('p')).toEqual([])
    const second = await disabled.forManagement('p', 'b')
    expect(second?.cue).toBe('second')
    expect(await disabled.change('p', 'b', second)).toBe(true)
    const old = await disabled.forManagement('p', 'a')
    expect(old?.cue).toBe('old')
    expect(await disabled.change('p', 'a', old, { ...old!, manual: true, quote: 'new', cue: 'new', seq: 8 })).toBe(true)
    expect(await disabled.change('p', 'a', await disabled.forManagement('p', 'a'))).toBe(true)
    expect(await store.readArchive('p')).toEqual([])
    expect(domain.table('vectors').size).toBe(0)
  } finally { await ctx.fiber.dispose() }
})

it.each(['archive', 'projects'] as const)('keeps the old revision and its vector when %s publication fails', async table => {
  const { ctx, domain, store, save } = await archiveFixture()
  try {
    await save(store, 'a', 'old')
    const fail = vi.spyOn(domain.table(table), 'put').mockRejectedValueOnce(new Error('write failed'))
    await expect(save(store, 'b', 'next')).rejects.toThrow('write failed')
    fail.mockRestore()
    expect((await store.read('p')).map(row => row.key)).toEqual(['a'])
    expect(await store.readArchive('p')).toEqual([])
    expect(domain.table('vectors').size).toBe(1)
    expect(await save(store, 'b', 'next')).toBe(true)
    expect((await store.readArchive('p')).map(row => row.key)).toEqual(['a'])
  } finally { await ctx.fiber.dispose() }
})

it('records a failed replay against the exact evicted patch, never against a newer replacement', async () => {
  const { ctx, store } = await archiveFixture()
  try {
    const key = 'lesson:patch-' + 'a'.repeat(24) + '-' + 'b'.repeat(32)
    const row = { key, seq: 4, kind: 'lesson' as const, cue: 'ci', quote: 'test', start: 0, length: 4,
      session: 's', time: Date.now(), manual: false, sourceKind: 'execution' as const,
      evidence: [{ seq: 3, type: 'tool/result' as const, time: Date.now(), digest: 'a'.repeat(64) }] }
    await store.change('p', key, undefined, row)
    const [seen] = await store.read('p')
    await store.change('p', 'lesson:other', undefined, { ...row, key: 'lesson:other', quote: 'more' })
    await store.feedback('p', seen!, false, 20, true)
    const [failed] = await store.readArchive('p')
    expect(failed?.feedback).toMatchObject({ failureCount: 1, needsReview: true })
    expect(failed?.verifiedReplays).toEqual({ passed: 0, failed: 1 })
    expect(await store.change('p', key, failed, { ...row, seq: 8, quote: 'done' })).toBe(true)
    await store.feedback('p', seen!, true, 30, true)
    expect((await store.read('p'))[0]?.feedback).toBeUndefined()
  } finally { await ctx.fiber.dispose() }
})

it('restores both buckets and discards the orphan vector on reopening after an interrupted rollback', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mindmem-recover-'))
  const path = join(dir, 'memory.sqlite')
  try {
    const first = await archiveFixture(path)
    try {
      await first.save(first.store, 'a', 'old')
      const failed = vi.spyOn(first.domain.table('projects'), 'put').mockRejectedValue(new Error('disk offline'))
      await expect(first.save(first.store, 'b', 'new')).rejects.toThrow('disk offline')
      await expect(first.store.read('p')).rejects.toThrow('disk offline')
      expect(first.domain.table('undo').size).toBe(1)
      failed.mockRestore()
      await expect(first.store.close()).rejects.toThrow('disk offline')
    } finally { await first.ctx.fiber.dispose() }
    const next = await archiveFixture(path)
    try {
      expect((await next.store.read('p')).map(row => row.key)).toEqual(['a'])
      expect(await next.store.readArchive('p')).toEqual([])
      expect(next.domain.table('undo').size).toBe(0)
      expect(next.domain.table('vectors').size).toBe(1)
      await next.store.close()
    } finally { await next.ctx.fiber.dispose() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

it('moves displaced notes into the archive when pinning after a capacity reduction', async () => {
  const { ctx, domain, store, save } = await archiveFixture()
  try {
    const larger = new Projects(domain, 2, 86400000, undefined, true)
    await save(larger, 'a', 'old')
    await save(larger, 'b', 'new')
    expect(await store.setPinned('p', 'a', (await store.forManagement('p', 'a'))!, true)).toBe(true)
    expect((await store.read('p')).map(row => row.key)).toEqual(['a'])
    expect((await store.readArchive('p')).map(row => row.key)).toEqual(['b'])
  } finally { await ctx.fiber.dispose() }
})

it('keeps a committed forget successful and retries deferred vector cleanup on the next write', async () => {
  const { ctx, domain, store, save } = await archiveFixture()
  try {
    await save(store, 'a', 'old')
    await save(store, 'b', 'new')
    const [old] = await store.readArchive('p')
    const gc = vi.spyOn(domain.table('vectors'), 'deleteMany').mockRejectedValueOnce(new Error('cleanup failed'))
    expect(await store.change('p', 'a', old)).toBe(true)
    expect(await store.readArchive('p')).toEqual([])
    expect(domain.table('undo').size).toBe(0)
    expect(await save(store, 'c', 'third')).toBe(true)
    expect(domain.table('vectors').size).toBe(2)
    expect(gc).toHaveBeenCalledTimes(2)
    gc.mockRestore()
  } finally { await ctx.fiber.dispose() }
})

it('deduplicates a verified archived quote without evicting the current rule, and permits relearning a missing source', async () => {
  const { ctx, store } = await archiveFixture()
  const { revision } = await import('../src/slots.ts')
  try {
    const save = (key: string, quote: string, seq: number, missing = new Set<string>()) =>
      store.change('p', key, undefined, { key, kind: 'project', cue: quote, quote, manual: false, session: 's',
        seq, time: Date.now(), start: 0, length: quote.length }, missing)
    await save('pm', 'Always use pnpm', 1)
    await save('release', 'Release on Friday', 2)
    await save('pm-alt', 'Always use pnpm', 3)
    expect((await store.read('p')).map(row => row.key)).toEqual(['release'])
    const [old] = await store.readArchive('p')
    expect(old?.key).toBe('pm')
    await save('pm-alt', 'Always use pnpm', 4, new Set([revision(old!)]))
    expect((await store.read('p')).map(row => row.key)).toEqual(['pm-alt'])
  } finally { await ctx.fiber.dispose() }
})
