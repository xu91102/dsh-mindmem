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

const newPrefix = 'Acorn Blossom Cranberry Dune Elm Flag Granite Heather Iris Jet Kiwi Laurel Maple Nimbus Olive Poppy Quartz Rush Summit Timber'.split(' ')
const newLocations = ('Adelaide Bilbao Cordoba Dalian Elgin Fuzhou Geneva Haifa Incheon Jersey Kigali Liverpool Malaga Ningbo Oulu Pescara Qingdao Ravenna Salzburg Tianjin ' +
  'Udine Vientiane Windsor Xining Yantai Zhuhai Albany Boston Cambridge Dundee Espoo Fez Gdansk Harbin Ipoh Jodhpur Kumamoto Leipzig Manila Nantes ' +
  'Oran Poznan Reading Suzhou Tampere Urumqi Verona Wuxi Xuzhou Yichang').split(' ')

const panels = {
  v10: { roots: prefix, cities: locations },
  v11: { roots: newPrefix, cities: newLocations },
  v12: {
    roots: 'Apricot Bramble Crystal Daisy Eagle Falcon Ginger Hawthorn Ink Jade Kestrel Lotus Meteor North Ocean Papaya Reed Saffron Tulip Willow'.split(' '),
    cities: ('Aalborg Almaty Arequipa Brasov Bruges Bursa Catania Cebu Changchun Chania Cork Daegu Durham Gijon Hamm Hangzhou Harare Havana Himeji Ipswich ' +
      'Kanazawa Lahti Leicester Linz Lodz Luton Malmo Matsue Metz Nagasaki Newcastle Nicosia Patras Perugia Pisa Puebla Regina Rimini Rosario Rouen ' +
      'Sendai Skopje Tainan Taunton Trieste Tromso Varna Vicenza Vigo Zlin').split(' '),
  },
  v13: {
    roots: 'Aster Badger Cliff Delta Flint Grove Harbor Hazel Ivory Jasmine Kite Lilac Mossy Oak Pine Rocky Spruce Swan Valley Wren'.split(' '),
    cities: ('Aberdeen Ankara Antwerp Atlanta Austin Bangkok Baltimore Beijing Bergen Brisbane Busan Cairo Chennai Dallas Dijon Florence Dover Genoa Ghent Graz ' +
      'Halifax Helsinki Hobart Honolulu Jaipur Kyoto Lima London Lancaster Madrid Mendoza Milan Monterrey Moscow Osaka Oslo Paris Perth Riga Rotterdam ' +
      'Seattle Shanghai Stockholm Taipei Tokyo Toledo Turin Bremen Warsaw Zurich').split(' '),
  },
}

type Panel = keyof typeof panels

/** Use each project name once and reserve a different old location for each reverse lookup. */
export function panelNames(seed: string, study: Panel = 'v10') {
  const { roots, cities: source } = panels[study]
  const names = shuffle(roots.flatMap(p => suffix.map(s => p + s)), seed + '/actors')
  const cities = shuffle(source, seed + '/offices')
  return (i: number) => {
    const offices = shuffle(cities.filter((_, j) => j !== i), seed + '/offices/' + i)
    offices.splice(3, 0, cities[i]!)
    return { offices, names: names.slice(i * 6, i * 6 + 6) }
  }
}

export function freshOrder(root: string, study: Panel = 'v10') {
  const seed = readFileSync(join(root, 'seed'), 'utf8').trim()
  const preceding = ['v9', 'v10', 'v11', 'v12', 'v13']
  const earlier = preceding.slice(0, preceding.indexOf(study)).map(version => {
    const path = new URL('../' + version + '/summary.json', import.meta.url)
    return JSON.parse(readFileSync(path, 'utf8')).seed as string
  })
  const seeds = [...earlier, seed]
  for (const value of seeds) assert.match(value, /^[0-9a-f]{32}$/u)
  assert.equal(new Set(seeds).size, seeds.length)
  const rows = [...publicSet(root, seed, earlier), ...timelines(seed + '/evaluation', panelNames(seed, study))]
  assert.equal(new Set(rows.map(h => h.id)).size, 250)
  assert.equal(new Set(rows.flatMap(h => h.questions.map(q => q.question))).size, 500)
  return order(root, rows)
}
