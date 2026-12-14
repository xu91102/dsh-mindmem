/** Disjoint public multi-hop block and fresh bilingual project timelines. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { order, publicSet, shuffle, timelines } from '../v9/tasks.ts'

const prefix = 'Amber Birch Cedar Dawn Echo Fern Gold Hearth Ice Juniper Key Lime Moss Night Opal Pearl Quiet Rose Snow Tide'.split(' ')
const suffix = 'bank bend dale falls field ford glen hill isle lake park path ridge shore vale'.split(' ')
const locations = ('Aarhus Bern Casablanca Dubai Eugene Fukuoka Galway Hamburg Izmir Juneau Kazan Lucerne Minsk Nassau Odense Padua Quanzhou Rome Seville Tallinn ' +
  'Uppsala Vilnius Worcester Yokohama Zermatt Bristol Chicago Detroit Edmonton Fargo Glasgow Hanover Indianapolis Jinan Kaohsiung Lyon ' +
  'Munich Newark Orlando Palermo Rabat Split Toronto Ulaanbaatar Victoria Wellington Xiangtan Yaounde Zibo Omaha').split(' ')

/** Use each project name once and reserve a different old location for each reverse lookup. */
export function panelNames(seed: string) {
  const names = shuffle(prefix.flatMap(p => suffix.map(s => p + s)), seed + '/actors')
  const cities = shuffle(locations, seed + '/offices')
  return (i: number) => {
    const offices = shuffle(cities.filter((_, j) => j !== i), seed + '/offices/' + i)
    offices.splice(3, 0, cities[i]!)
    return { offices, names: names.slice(i * 6, i * 6 + 6) }
  }
}

export function freshOrder(root: string) {
  const seed = readFileSync(join(root, 'seed'), 'utf8').trim()
  const prior = JSON.parse(readFileSync(new URL('../v9/summary.json', import.meta.url), 'utf8')).seed
  assert.match(seed, /^[0-9a-f]{32}$/u)
  assert.match(prior, /^[0-9a-f]{32}$/u)
  assert.notEqual(seed, prior)
  const rows = [...publicSet(root, seed, prior), ...timelines(seed + '/evaluation', panelNames(seed))]
  assert.equal(new Set(rows.map(h => h.id)).size, 250)
  assert.equal(new Set(rows.flatMap(h => h.questions.map(q => q.question))).size, 500)
  return order(root, rows)
}
