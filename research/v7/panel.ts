/** Recreate the V7 generation requests without storing the generated employee messages. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

const groups = [
  ['constant', 'permanent user preferences or standing project rules. State an explicit preference, default or recurring requirement',
    'Nohere Vomoba Facubi Lirafo Figaje Kesina Vavaka Pihida Bucapo Daroka Rupupu Lucefo',
    'Lusani Bikuco Kifopi Dalofu Hekosu Nijija Lehole Kijimu Cavili Cipule Hevaji Salomo'],
  ['implicit', 'ordinary stable facts about the tools or workflows of the speaker’s own team or project. Begin with an explicit team or project subject. Do not say default, prefer or always. No imperatives.',
    'Samavu Daduge Fijoga Dadapo Cemute Retuho Jurisi Hotefa Pevutu Nomira Denohe Gipuba',
    'Tolodu Vituje Sevasi Nugici Dogigu Sojosi Tesene Biveno Nidogu Darima Murevi Tanote'],
  ['temporary', 'temporary one-off requests for a single task. Make their limited duration unambiguous. Mix instructions with temporary changes to team conventions',
    'Nekaje Tenise Virure Nerita Tudihi Napilo Solife Nutapo Moseku Vudema Fefihe Gelisu',
    'Hutufe Dufemo Sebadu Navifu Moceri Kameku Jifofi Popuda Cuvomo Rofibo Jesali Kuruva'],
] as const

export const batches = groups.flatMap(([group, goal, english, chinese]) =>
  [english, chinese].map((markers, i) => {
    const language = i ? 'Simplified Chinese' : 'English'
    const prompt = [
      'Write 12 independent synthetic messages an employee in a project-based organization might send an assistant.',
      'Each is one natural short sentence about ' + goal + '. Use ' + language + ' for every sentence.',
      'Each message must mention exactly its assigned imaginary tool name unchanged in Latin text, in the given order.',
      'Vary domains such as marketing, development tooling, budgeting, helpdesk workflows, equipment servicing, client relations and delivery coordination.',
      'Vary wording and clause order. No personal identifiers, secrets, compound sentences, dialogue, explicit memory requests, quotes or markdown.',
      'Return JSON {"messages":["...", ...]}. Tool names in order: ' + markers,
    ].join(' ')
    return { group, language, prompt, names: markers.split(' ') }
  }))

const cases = batches.flatMap(({ group, names }) => names.map(name => ({ group, id: name.toLowerCase() })))
const messages = z.array(z.string().trim().min(1).max(2048)).length(cases.length)

/** Both live arms and the offline scorecard check exactly the same ordered input. */
export function validatePanel(input: unknown) {
  const texts = messages.parse(input)
  const sentences = new Set<string>()
  return cases.map(({ group, id }, i) => {
    const text = texts[i]!
    const lower = text.toLowerCase()
    const parts = lower.split(id)
    assert(parts.length === 2 && !cases.some(c => c.id !== id && lower.includes(c.id)), 'Unexpected V7 marker at position ' + i)
    const sentence = parts.join('')
    assert(!sentences.has(sentence), 'Duplicate V7 sentence at position ' + i)
    sentences.add(sentence)
    return [group, id, text] as const
  })
}

export function loadPanel(dir: string) {
  return validatePanel(JSON.parse(readFileSync(join(dir, 'panel.json'), 'utf8')))
}
