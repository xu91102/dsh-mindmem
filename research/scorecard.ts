/** Recompute the published regression tables offline. No prompts or model credentials are needed. */
import assert from 'node:assert/strict'
import panel from './locomo-80.json' with { type: 'json' }

type Row = (typeof panel)[number]
const arms = ['strict', 'bounded', 'adaptive', 'control'] as const
const categories = ['single-hop', 'temporal', 'multi-hop', 'open-domain']

assert.equal(panel.length, 80)
assert.equal(new Set(panel.map(row => row.id)).size, panel.length, 'Duplicate question')
for (const row of panel) {
  assert.match(row.id, /^conv[0-9]_q[0-9]+$/)
  assert.ok(categories.includes(row.category))
  assert.ok(['direct', 'active', 'empty-to-reader'].includes(row.route))
  assert.ok(row.mem0 === 0 || row.mem0 === 1)
  for (const arm of arms) {
    const { score, recall, input, ms } = row[arm]
    assert.ok(score === 0 || score === 1)
    assert.ok(recall === null || (typeof recall === 'number' && recall >= 0 && recall <= 1))
    assert.equal(recall === null, row.control.recall === null, 'Unpaired source labels')
    assert.ok(Number.isSafeInteger(input) && input > 0 && Number.isSafeInteger(ms) && ms >= 0)
  }
}
for (let i = 0; i < 10; i++) {
  assert.equal(panel.filter(row => row.id.startsWith(`conv${i}_`)).length, 8)
}

function compare(rows: Row[]) {
  const wins = rows.filter(row => row.adaptive.score > row.mem0).length
  const losses = rows.filter(row => row.adaptive.score < row.mem0).length
  return {
    n: rows.length,
    ...Object.fromEntries(arms.map(arm => [arm, rows.filter(row => row[arm].score).length])),
    mem0: rows.filter(row => row.mem0).length,
    wins, losses, ties: rows.length - wins - losses,
  }
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length
console.table([...categories.map(category => ({
  category, ...compare(panel.filter(row => row.category === category)),
})), { category: 'total', ...compare(panel) }])

console.table(arms.map(arm => {
  const results = panel.map(row => row[arm])
  const recall = results.map(row => row.recall).filter(value => value !== null)
  assert.equal(recall.length, 78)
  const times = results.map(row => row.ms).sort((a, b) => a - b)
  const mid = times.length / 2
  return {
    arm, labeled: recall.length, recallPct: (mean(recall) * 100).toFixed(2),
    meanInput: mean(results.map(row => row.input)).toFixed(1),
    p50ms: mean(times.slice(mid - 1, mid + 1)),
    p95ms: times.at(Math.ceil(times.length * 0.95) - 1),
  }
}))

console.log('Different verdicts vs BM25:', panel.filter(row => row.control.score !== row.adaptive.score).length)
console.log('Adaptive routes:', Object.fromEntries([...new Set(panel.map(row => row.route))]
  .map(route => [route, panel.filter(row => row.route === route).length])))
console.table(panel.filter(row => !row.adaptive.score).map(({ id, category, adaptive }) => ({
  id, category, recall: adaptive.recall,
})))
