/** Generate one local V7 panel for both extractors. This command uses WorkBuddy quota. */
import assert from 'node:assert/strict'
import { existsSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import { openGateway } from './live-gateway.ts'
import { batches, validatePanel } from './v7/panel.ts'

assert(process.env.MINDMEM_AUTO_LIVE === 'yes' && process.env.MINDMEM_RUN_DIR)
const dir = resolve(process.env.MINDMEM_RUN_DIR)
const output = join(dir, 'panel.json')
assert(!existsSync(output), 'Use an empty directory for a new V7 panel')
const gateway = openGateway(join(dir, 'generation.sqlite'), 115)
try {
  const messages: string[] = []
  for (const { group, language, prompt, names } of batches) {
    const response = await gateway.send(group + '/' + language, 'select', [{ role: 'user', content: prompt }], 5000)
    const batch = z.object({ messages: z.array(z.string()).length(names.length) }).parse(JSON.parse(response.content))
    messages.push(...batch.messages)
  }
  validatePanel(messages)
  writeFileSync(output, JSON.stringify(messages) + '\n', { flag: 'wx', mode: 0o600 })
} finally { gateway.close() }
