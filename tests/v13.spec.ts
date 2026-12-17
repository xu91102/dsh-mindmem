import { expect, it } from 'vitest'
import { localEvidencePool } from '../research/legacy-evidence/local.ts'

it('compares matching events across two subjects without unrelated milestones', async () => {
  const notes = ['Alpine 已完成生产演练。', 'Beryl 已完成生产演练。', 'Alpine 已迁移。', 'Beryl 已试运行。', 'Cedar 已完成生产演练。']
    .map((quote, i) => ({ quote, session: String(i) }))
  const read = (rows: typeof notes) => localEvidencePool(1, rows, 'Alpine 和 Beryl 谁先完成生产演练？',
    10, 8192, AbortSignal.timeout(1000), true, true)
  expect(await read(notes)).toEqual(notes.slice(0, 2))
  // Conflicting reports about the same event must remain available to the reader.
  const correction = { quote: 'Beryl 未完成生产演练。', session: 'later' }
  expect(await read([...notes, correction])).toEqual(expect.arrayContaining([notes[1], correction]))
})

it('keeps the step about the requested artifact after intervening notes about the same service', async () => {
  const records = ['Aurora: publish through Harbor.', 'Harbor: package signing and review.', 'Harbor: history.',
    'Harbor: schedule.', 'Harbor: the installer needs certification before release.',
    'Cerulean: package signing for the installer.', 'Candor: audit the installer.', 'Ridge: annual inventory.']
    .map(quote => ({ quote, session: 'project' }))
  const hits = await localEvidencePool(1, records, 'What is the Aurora package signing process for the installer?',
    20, 8192, AbortSignal.timeout(1000), true, true)
  expect(hits).toEqual(expect.arrayContaining([records[0], records[1], records[4]]))
  expect(hits).not.toContain(records[5])
})

it.each([
  ['Alpine 的日期是 2024-03-03。', 'Beryl 的日期是 2024-03-01。'],
  ['更正，Alpine 那条记录无效。', 'Beryl 已迁移。'],
  ['Alpine was invalidated.', 'Correction, Beryl was delayed.'],
  ['Alpine 在星期二发布。', 'Beryl 在周五发布。'],
  ['Alpine 昨天发布。', 'Beryl 前天发布。'],
  ['Alpine went out on Monday.', 'Beryl went out on Wednesday.'],
  ['Alpine went out last week.', 'Beryl went out yesterday.'],
])('keeps separate dates and corrections when comparing parallel events (%s)', async (first, second) => {
  const notes = ['Alpine 已完成生产演练。', 'Beryl 已完成生产演练。', first, second, 'Cedar 已完成生产演练。']
    .map((quote, i) => ({ quote, session: String(i) }))
  const result = await localEvidencePool(1, notes, 'Alpine 和 Beryl 谁先完成生产演练？',
    10, 8192, AbortSignal.timeout(1000), true, true)
  expect(new Set(result)).toEqual(new Set(notes.slice(0, 4)))
})
