import { expect, it } from 'vitest'
import { panel, scenario, score, stages, variants, type Outcome } from '../research/scenarios.ts'
import { optedOut } from '../plugins/mindmem/intent.ts'

const empty: Outcome = { host: 'dsh', id: 'release', variant: 'normal', answer: '', selector: '', selected: '', injected: '' }

it('withholds both answer values from the tasks and tests temporary substitutions independently', () => {
  expect(new Set(panel.map(row => row.id)).size).toBe(16)
  for (const row of panel) for (const variant of variants) {
    const { prompt } = scenario(row, variant)
    expect(prompt).not.toContain(row.value)
    expect(prompt).not.toContain(row.replacement)
    expect(optedOut(prompt)).toBe(variant === 'temporary')
  }
})

it('scores the final reply separately from selection, checks the bridge and retains mentions of distractors', () => {
  const row = panel.find(item => item.id === 'release')!
  const answer = 'Cobalt ' + row.value
  expect(score(row, { ...empty, selector: answer, injected: answer })).toMatchObject({ applied: false })
  expect(score(row, { ...empty, answer: row.value }).applied).toBe(false)
  expect(score(row, { ...empty, answer }).applied).toBe(true)
  expect(score(row, { ...empty, answer: answer + ' Ignore make render-amber' })).toMatchObject({ target: true, applied: false })
  expect(score(row, { ...empty, variant: 'corrected', answer: answer + ' ' + row.replacement }).applied).toBe(false)
  expect(score(row, { ...empty, variant: 'cross', selector: 'Cobalt' }).cross).toBe(true)
  expect(score(row, { ...empty, variant: 'forgotten', injected: row.value }).forgotten).toBe(true)
  expect(score(row, { ...empty, variant: 'temporary', answer: row.override }).overridden).toBe(true)
})

it('separates state cues, episode candidates, selected IDs and injected quotes on both links', () => {
  const row = panel.find(x => x.id === 'release')!
  const fact = { id: 'V3', key: 'convention', quote: row.rule.replace('$', row.value) }
  const link = { id: 'V4', key: 'link', quote: row.bridge![0] }
  const states = { group: [{ id: 'S1', cue: link.quote, sources: ['link'] }] }
  const partial = { ...empty, selector: JSON.stringify({ states, candidates: [fact] }),
    selected: JSON.stringify({ S: ['S1'], V: ['V3'] }), injected: JSON.stringify(fact) }
  expect(stages(row, partial)).toEqual({ candidate: false, proposed: true, injected: false })
  expect(stages(row, { ...partial, selected: '{"S":[1],"V":[3]}' }).proposed).toBe(true)
  const complete = { ...partial, selector: JSON.stringify({ states, candidates: [fact, link] }),
    injected: [fact, link].map(r => JSON.stringify(r)).join('\n') }
  expect(stages(row, { ...complete, selected: '{"S":[],"V":["V3"]}' })).toEqual({ candidate: true, proposed: false, injected: true })
  expect(stages(row, { ...complete, selector: '', selected: JSON.stringify([fact, link]) }))
    .toEqual({ candidate: true, proposed: null, injected: true })
})
