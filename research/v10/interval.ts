import { createHash } from 'node:crypto'

interface Cluster {
  i: number
  group: string
}

/** Paired percentile bootstrap of a mean difference. Keep all questions about one history together. */
export function pairedInterval<T extends Cluster>(rows: T[], difference: (row: T) => number) {
  const articles = new Map<number, number>()
  const timelines = new Map<number, number>()
  for (const row of rows) {
    const group = row.group === 'public' ? articles : timelines
    group.set(row.i, (group.get(row.i) ?? 0) + difference(row))
  }
  // The study uses a fixed number of questions per history inside each stratum.
  const strata = [[...articles.values()], [...timelines.values()]]
  let block = 0
  let bytes = Buffer.alloc(0)
  let position = 0
  function draw(n: number) {
    if (position >= bytes.length) {
      bytes = createHash('sha256').update('V10/paired/' + block++).digest()
      position = 0
    }
    const value = bytes.readUInt32BE(position)
    position += 4
    return Math.floor(value * n / 2 ** 32)
  }
  const gaps = Array.from({ length: 2000 }, () => {
    let total = 0
    for (const sample of strata) for (let i = 0; i < sample.length; i++) total += sample[draw(sample.length)]!
    return Number((total / rows.length).toFixed(2))
  }).sort((a, b) => a - b)
  return [gaps[49]!, gaps[1949]!]
}
