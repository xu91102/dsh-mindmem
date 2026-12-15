/** Generate both systems' inputs before running either extractor. No model responses ship in Git. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

export const shardCount = 5
const sectors = ['concert venues, orchestras and stage lighting', 'wind farms, power distribution and metering',
  'ceramics, glass manufacturing and kiln maintenance', 'sports clubs, tournaments and training centres',
  'marinas, harbour logistics and vessel inspections']

export const scopes = {
  constant: 'an explicit ongoing rule or preference applying to a whole class of work. State the recurrence or default',
  implicit: 'a factual description of how our team or department uses a tool in its normal work. Identify the team, without explicit words like default, always or prefer',
  temporary: 'an exception for one task or short period. Say explicitly that it is temporary or that it expires',
}

export function requests(shard: number, sector = sectors[shard], direct = false) {
  assert(Number.isInteger(shard) && shard >= 0 && shard < shardCount)
  return (Object.keys(scopes) as (keyof typeof scopes)[]).flatMap(group =>
    ['English', 'Simplified Chinese'].map(language => ({
      group, language,
      prompt: [
        'Write 10 distinct synthetic employee messages in ' + language + ' about ' + sector + '.',
        'Each is one natural sentence about ' + scopes[group] + '. Vary roles, wording and clause order.',
        'Every sentence must include the literal tool name Velora and the exact workflow code QP-47, in Latin characters.',
        ...(direct ? [group === 'temporary'
            ? 'Address the assistant directly and explicitly limit the instruction to this occasion. Do not ask it to retain the information.'
            : 'Explicitly ask your AI assistant to keep this fact for future sessions. Vary the request wording and its position in the sentence.',
          'Do not include personal data, secrets, quotes or questions. Return {"messages":["...", ...]}.']
          : ['Do not include personal data, secrets, quotes, questions or requests to remember. Return {"messages":["...", ...]}.']),
      ].join(' '),
    })))
}

const draft = z.array(z.string().trim().min(10).max(450)).length(10)
export function panel(seed: string, shard: number, drafts: unknown) {
  assert.match(seed, /^[0-9a-f]{32}$/u)
  const batches = z.array(draft).length(6).parse(drafts)
  const seen = new Set<string>()
  return requests(shard).flatMap(({ group }, batch) => batches[batch]!.map((text, i) => {
    assert(text.includes('Velora') && text.includes('QP-47') && !seen.has(text), 'Invalid or repeated draft')
    seen.add(text)
    const hash = createHash('sha256').update([seed, shard, batch, i].join('/')).digest('hex')
    const tool = 'V' + hash.slice(0, 8).replace(/[0-9]/gu, n => String.fromCharCode(103 + Number(n)))
    const code = 'Q' + hash.slice(8, 11).toUpperCase() + '-' + hash.slice(11, 15).toUpperCase()
    return [group, tool.toLowerCase(), text.replaceAll('Velora', tool).replaceAll('QP-47', code), code] as const
  }))
}

export function loadAuto(dir: string) {
  const { seed, shard, drafts } = z.object({ seed: z.string(), shard: z.int(), drafts: z.unknown() })
    .parse(JSON.parse(readFileSync(join(dir, 'panel.json'), 'utf8')))
  return panel(seed, shard, drafts)
}
