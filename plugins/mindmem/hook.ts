/** Native plugin hooks. Input comes only from stdin, never from a shell interpolation. */
import { realpathSync, statSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { loadClientConfig, type ClientMemoryConfig } from './config.ts'
import { warn } from './core/diagnostics.ts'
import { memoryAccess } from './intent.ts'
import { privateInput } from './privacy.ts'
import { learn } from './learning.ts'
import { sensitive } from './sensitive.ts'
import { memory, recallWithEmbeddings, sensitiveNote, validKey, validText, type Client, type Request } from './store.ts'

const usage = 'Usage: mindmem set KEY TEXT | show KEY | search TEXT | pin KEY | unpin KEY | forget KEY | list | pause | resume | status'

function parse(command: string): Request | string {
  if (sensitive(command)) return 'Refused a potentially sensitive note or query.'
  if (/[\r\n]/u.test(command)) return usage
  const [, action, rest = ''] = /^mindmem +([a-z]+)(?: +(.+))?$/u.exec(command) ?? []
  switch (action) {
    case 'set':
    case 'remember': {
      const [key = '', ...words] = rest.split(' ')
      const quote = words.join(' ').trim()
      if (sensitiveNote(key, quote) || privateInput(quote)) return 'Refused a potentially sensitive note or query.'
      return validKey(key) && validText(quote) ? { action: 'set', key, quote } : usage
    }
    case 'show':
    case 'forget':
    case 'pin':
    case 'unpin':
      return validKey(rest) ? { action, key: rest } : usage
    case 'search':
      return validText(rest) ? { action, query: rest } : usage
    case 'list':
    case 'pause':
    case 'resume':
    case 'status':
      return rest ? usage : { action }
    default:
      return usage
  }
}

function project(client: Client, input: Record<string, unknown>): string | undefined {
  const roots = input.workspace_roots
  const path = client === 'cursor' ? (Array.isArray(roots) && roots.length === 1 ? roots[0] : undefined) : input.cwd
  if (typeof path !== 'string' || !isAbsolute(path)) return
  const canonical = realpathSync.native(path)
  if (statSync(canonical).isDirectory()) return canonical
}

async function handle(client: Client, input: Record<string, unknown>) {
  const cursor = client === 'cursor'
  const start = cursor && input.hook_event_name === 'sessionStart'
  const submit = input.hook_event_name === (cursor ? 'beforeSubmitPrompt' : 'UserPromptSubmit')
  const skip = cursor && submit ? { continue: true } : {}
  const stop = !cursor && input.hook_event_name === 'Stop'
  if ((!start && !submit && !stop) || input.agent_id || input.is_background_agent || input.agent_type) return skip
  const prompt = submit && typeof input.prompt === 'string' ? input.prompt.trim() : ''
  const command = /^mindmem +(?:set|remember|show|forget|pin|unpin|search|list|pause|resume|status)(?:\s|$)/u.test(prompt)
  const reply = (text: string) => cursor ? { continue: false, user_message: text } : { decision: 'block', reason: text }
  try {
    const cwd = project(client, input)
    if (!cwd) return command ? reply('MindMem needs one local project directory.') : skip
    const session = input.session_id ?? input.conversation_id
    const path = process.env.MINDMEM_AGENT_PROFILE || process.env.MINDMEM_CONFIG
    let cfg: ClientMemoryConfig | undefined | null
    try { cfg = loadClientConfig(path, cwd) }
    catch (error) {
      warn('config', error)
      cfg = null // Revoke pending writes without switching stores.
    }
    if (!cursor && typeof session === 'string' && session.trim()) {
      const learned = await learn(client, cwd, session, input, path, command, cfg).catch((error: unknown) => {
        warn('learning', error)
        return {}
      })
      if (!command && learned) return learned
    }
    if (cfg === null) return command ? reply('MindMem unavailable. Check the private config.') : skip
    if (stop || (!start && !command && (cursor || Buffer.byteLength(prompt) > 16384 || memoryAccess(prompt) === 'off'))) return skip
    const request: Request | string = command ? parse(prompt) : start ? { action: 'start' } : { action: 'recall', query: prompt }
    if (typeof request === 'string') return reply(request)
    const id = input.session_id ?? input.conversation_id
    if (typeof id !== 'string' || !id.trim()) return command ? reply('MindMem needs a session ID.') : skip
    const text = request.action === 'recall' && cfg?.embedding && memoryAccess(prompt) === 'learn'
      ? await recallWithEmbeddings(client, cwd, prompt, cfg, AbortSignal.timeout(4000))
      : memory(client, cwd, id, request, cfg)
    if (command) return reply(text)
    if (!text) return skip
    return cursor ? { additional_context: text }
      : { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: text } }
  } catch (error) {
    warn('hook', error)
    // Do not leak local paths or note contents into an unrelated user turn.
    return command ? reply('MindMem unavailable. Check the project and local storage.') : skip
  }
}

async function main() {
  const client = process.argv[2]
  if (client !== 'claude' && client !== 'cursor' && client !== 'codex') return {}
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of process.stdin) {
    total += chunk.length
    if (total > 1024 * 1024) return {}
    chunks.push(chunk)
  }
  const input: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {}
  return handle(client, input as Record<string, unknown>)
}

if (process.platform !== 'win32') process.umask(0o077)
const response = await main().catch((error: unknown) => {
  warn('hook input', error)
  return {}
})
process.stdout.write(JSON.stringify(response) + '\n')
