/** Zero-dependency stdio JSON-RPC 2.0 MCP server for Cursor, Windsurf, Cline, Zed, and Claude/Codex. */
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadClientConfig, type ClientMemoryConfig } from './config.ts'
import { manifests } from './manifests.ts'
import { privateInput } from './privacy.ts'
import {
  format, hash, initialize, open, read, readArchived, recallWithEmbeddings,
  resolveClientFileRefs, sensitiveNote, validKey, validText, withStaleFiles, change,
  type Client, type StoreOptions,
} from './store.ts'

const root = dirname(fileURLToPath(import.meta.url))
const version = (() => {
  try { return String((JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version?: unknown }).version ?? '0.3.0') }
  catch { return '0.3.0' }
})()

const TOOLS = [
  {
    name: 'mindmem_recall',
    description: 'Recall source-verified project rules, commands, and conventions for a workspace directory.',
    inputSchema: {
      type: 'object',
      properties: {
        cwd: { type: 'string', description: 'Absolute path to the project directory.' },
        query: { type: 'string', description: 'Task description or question to match against saved project notes.' },
        limit: { type: 'integer', minimum: 1, maximum: 20, description: 'Maximum matches to return (default 5).' },
      },
      required: ['cwd', 'query'],
      additionalProperties: false,
    },
  },
  {
    name: 'mindmem_remember',
    description: 'Save or update a durable project rule with optional manifest file snapshots for staleness detection.',
    inputSchema: {
      type: 'object',
      properties: {
        cwd: { type: 'string', description: 'Absolute path to the project directory.' },
        key: { type: 'string', description: 'Short stable note key (1-64 chars: letters, digits, ., _, -).' },
        quote: { type: 'string', description: 'Exact concise rule or workflow note (max 1200 UTF-8 bytes).' },
        filePaths: { type: 'array', items: { type: 'string' }, maxItems: 6, description: 'Optional workspace-relative files to snapshot for drift detection.' },
        pin: { type: 'boolean', description: 'Protect this rule from 90-day expiry and 96-note eviction.' },
      },
      required: ['cwd', 'key', 'quote'],
      additionalProperties: false,
    },
  },
  {
    name: 'mindmem_forget',
    description: 'Delete a saved active or archived note by exact key.',
    inputSchema: {
      type: 'object',
      properties: {
        cwd: { type: 'string', description: 'Absolute path to the project directory.' },
        key: { type: 'string', description: 'Exact note key to delete.' },
      },
      required: ['cwd', 'key'],
      additionalProperties: false,
    },
  },
  {
    name: 'mindmem_list',
    description: 'List saved active (and optionally archived) notes for a project directory with staleFiles indicators.',
    inputSchema: {
      type: 'object',
      properties: {
        cwd: { type: 'string', description: 'Absolute path to the project directory.' },
        includeArchived: { type: 'boolean', description: 'Include cold-archived entries when archive storage is active.' },
      },
      required: ['cwd'],
      additionalProperties: false,
    },
  },
  {
    name: 'mindmem_show',
    description: 'Inspect one saved note by exact key, including saved timestamp and staleFiles markers.',
    inputSchema: {
      type: 'object',
      properties: {
        cwd: { type: 'string', description: 'Absolute path to the project directory.' },
        key: { type: 'string', description: 'Exact note key.' },
      },
      required: ['cwd', 'key'],
      additionalProperties: false,
    },
  },
  {
    name: 'mindmem_status',
    description: 'Check MindMem store status, note counts, paused state, and configured embeddings.',
    inputSchema: {
      type: 'object',
      properties: {
        cwd: { type: 'string', description: 'Absolute path to the project directory.' },
      },
      required: ['cwd'],
      additionalProperties: false,
    },
  },
] as const

interface ServerOptions {
  storeClient: Client | 'shared'
  explicitShared: boolean
}

function parseServerArgs(args: string[]): ServerOptions | undefined {
  let storeClient: Client | 'shared' = 'shared'
  let explicitShared = false
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--shared') {
      storeClient = 'shared'
      explicitShared = true
    } else if (arg === '--client') {
      const next = args[++i]
      if (next !== 'claude' && next !== 'codex' && next !== 'cursor') return undefined
      storeClient = next
    } else {
      return undefined
    }
  }
  return { storeClient, explicitShared }
}

function canonicalDir(rawCwd: unknown): string | undefined {
  if (typeof rawCwd !== 'string' || !isAbsolute(rawCwd)) return undefined
  try {
    const real = realpathSync.native(rawCwd)
    return statSync(real).isDirectory() ? real : undefined
  } catch {
    return undefined
  }
}

function toolReply(text: string, isError = false) {
  return { content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) }
}

function clampLimit(raw: unknown, fallback = 5, max = 20): number {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 1) return fallback
  return Math.min(max, raw)
}

async function callTool(name: string, args: Record<string, unknown>, serverOpts: ServerOptions) {
  const cwd = canonicalDir(args.cwd)
  if (!cwd) return toolReply('MindMem needs an absolute existing project directory in cwd.', true)

  const configPath = process.env.MINDMEM_AGENT_PROFILE || process.env.MINDMEM_CONFIG
  let cfg: ClientMemoryConfig | undefined
  try {
    cfg = loadClientConfig(configPath, cwd)
  } catch {
    return toolReply('MindMem unavailable. Check private config permissions and fields.', true)
  }

  const sharedStore = serverOpts.explicitShared
    ? true
    : serverOpts.storeClient === 'shared'
      ? (cfg?.sharedStore ?? true)
      : (cfg?.sharedStore ?? false)
  const storeOpts: StoreOptions = {
    sharedStore,
    archive: cfg?.archive ?? true,
    embedding: cfg?.embedding,
  }
  const client: Client | 'shared' = sharedStore ? 'shared' : serverOpts.storeClient
  const project = hash(cwd)
  const now = Date.now()

  switch (name) {
    case 'mindmem_status': {
      const db = open(client, 'existing', storeOpts)
      if (!db) {
        return toolReply(`MindMem active (${sharedStore ? 'shared' : client}). 0 notes.${cfg?.embedding ? ` Embedding: ${cfg.embedding.model}` : ''}`)
      }
      try {
        db.exec('PRAGMA busy_timeout = 1200')
        const paused = Boolean(db.prepare('SELECT 1 FROM paused WHERE project = ?').get(project))
        const active = read(db, project, now)
        const activeKeys = new Set(active.map(r => r.key))
        const archived = storeOpts.archive ? readArchived(db, project, now).filter(r => !activeKeys.has(r.key)).length : 0
        const embed = cfg?.embedding ? ` Embedding: ${cfg.embedding.model}.` : ''
        return toolReply(`MindMem ${paused ? 'paused' : 'active'} (${sharedStore ? 'shared' : client}). ${active.length} notes.${archived ? ` (${archived} archived)` : ''}${embed}`)
      } finally {
        db.close()
      }
    }

    case 'mindmem_list': {
      const db = open(client, 'read', storeOpts)
      if (!db) return toolReply('No matching note.')
      try {
        db.exec('PRAGMA busy_timeout = 1200')
        if (db.prepare('SELECT 1 FROM paused WHERE project = ?').get(project)) return toolReply('MindMem paused.')
        const rows = read(db, project, now)
        if (args.includeArchived === true && storeOpts.archive) {
          const keys = new Set(rows.map(r => r.key))
          rows.push(...readArchived(db, project, now).filter(r => !keys.has(r.key)))
        }
        return toolReply(format(withStaleFiles(cwd, rows), false))
      } finally {
        db.close()
      }
    }

    case 'mindmem_show': {
      if (typeof args.key !== 'string' || !validKey(args.key)) return toolReply('Invalid key.', true)
      const db = open(client, 'read', storeOpts)
      if (!db) return toolReply('No matching note.')
      try {
        db.exec('PRAGMA busy_timeout = 1200')
        if (db.prepare('SELECT 1 FROM paused WHERE project = ?').get(project)) return toolReply('MindMem paused.')
        const active = read(db, project, now, { key: args.key })
        const hit = active.length || !storeOpts.archive ? active : readArchived(db, project, now, { key: args.key })
        return toolReply(format(withStaleFiles(cwd, hit), false))
      } finally {
        db.close()
      }
    }

    case 'mindmem_recall': {
      if (typeof args.query !== 'string' || !args.query.trim() || Buffer.byteLength(args.query) > 16384) {
        return toolReply('Provide a concise non-empty query string.', true)
      }
      const limit = clampLimit(args.limit, 5, 20)
      const text = await recallWithEmbeddings(client, cwd, args.query, storeOpts, AbortSignal.timeout(4500), limit, true)
      return toolReply(text || 'No matching project notes.')
    }

    case 'mindmem_remember': {
      if (typeof args.key !== 'string' || !validKey(args.key)) return toolReply('Invalid note key.', true)
      if (typeof args.quote !== 'string' || !validText(args.quote)) return toolReply('Invalid note quote (1-1200 UTF-8 bytes).', true)
      if (sensitiveNote(args.key, args.quote) || privateInput(args.quote)) {
        return toolReply('Refused a potentially sensitive or private note.', true)
      }
      const userPaths = Array.isArray(args.filePaths)
        ? args.filePaths.filter((p): p is string => typeof p === 'string')
        : []
      const fileRefs = resolveClientFileRefs(cwd, [...userPaths, ...manifests])
      const db = open(client, 'write', storeOpts)!
      try {
        db.exec('PRAGMA busy_timeout = 1200')
        db.exec('BEGIN IMMEDIATE')
        initialize(db, storeOpts)
        if (db.prepare('SELECT 1 FROM paused WHERE project = ?').get(project)) {
          db.exec('ROLLBACK')
          return toolReply('MindMem paused.')
        }
        const saved = change(db, project, 'mcp', { action: 'set', key: args.key, quote: args.quote }, now, false, {
          archive: storeOpts.archive,
          fileRefs,
        })
        if (args.pin === true && saved.startsWith('Saved ')) {
          change(db, project, 'mcp', { action: 'pin', key: args.key }, now, false, storeOpts)
        }
        db.exec('COMMIT')
        return toolReply(args.pin === true && saved.startsWith('Saved ') ? `${saved} (pinned)` : saved)
      } finally {
        db.close()
      }
    }

    case 'mindmem_forget': {
      if (typeof args.key !== 'string' || !validKey(args.key)) return toolReply('Invalid note key.', true)
      const db = open(client, 'existing', storeOpts)
      if (!db) return toolReply('No matching note.')
      try {
        db.exec('PRAGMA busy_timeout = 1200')
        db.exec('BEGIN IMMEDIATE')
        const out = change(db, project, 'mcp', { action: 'forget', key: args.key }, now, false, storeOpts)
        db.exec('COMMIT')
        return toolReply(out)
      } finally {
        db.close()
      }
    }

    default:
      return toolReply(`Unknown tool: ${name}`, true)
  }
}

export async function runMcpServer(args: string[]): Promise<number> {
  const opts = parseServerArgs(args)
  if (!opts) {
    process.stderr.write('Usage: mindmem mcp [--shared] [--client claude|codex|cursor]\n')
    return 2
  }

  const send = (payload: Record<string, unknown>) => {
    process.stdout.write(JSON.stringify(payload) + '\n')
  }

  let queue = Promise.resolve()
  const enqueueLine = (line: string) => {
    const trimmed = line.trim()
    if (!trimmed) return
    queue = queue.then(async () => {
      let msg: Record<string, unknown>
      try {
        const parsed: unknown = JSON.parse(trimmed)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } })
          return
        }
        msg = parsed as Record<string, unknown>
      } catch {
        send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
        return
      }

      const id = Object.hasOwn(msg, 'id') ? (msg.id as string | number | null) : undefined
      const method = typeof msg.method === 'string' ? msg.method : ''
      if (id === undefined) return // Notification

      const params = (msg.params && typeof msg.params === 'object' && !Array.isArray(msg.params))
        ? msg.params as Record<string, unknown>
        : {}

      try {
        if (method === 'initialize') {
          const reqVersion = params.protocolVersion === '2025-03-26' ? '2025-03-26' : '2024-11-05'
          send({
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion: reqVersion,
              capabilities: { tools: {} },
              serverInfo: { name: 'mindmem', version },
            },
          })
          return
        }
        if (method === 'ping') {
          send({ jsonrpc: '2.0', id, result: {} })
          return
        }
        if (method === 'tools/list') {
          send({ jsonrpc: '2.0', id, result: { tools: TOOLS } })
          return
        }
        if (method === 'tools/call') {
          const toolName = typeof params.name === 'string' ? params.name : ''
          const toolArgs = (params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments))
            ? params.arguments as Record<string, unknown>
            : {}
          const result = await callTool(toolName, toolArgs, opts)
          send({ jsonrpc: '2.0', id, result })
          return
        }
        send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } })
      } catch {
        send({ jsonrpc: '2.0', id, result: toolReply('MindMem internal error.', true) })
      }
    })
  }

  const decoder = new TextDecoder('utf-8')
  let remainder = ''
  let discarding = false
  const MAX_LINE_CHARS = 1024 * 1024
  const feed = (text: string) => {
    remainder += text
    while (true) {
      const idx = remainder.indexOf('\n')
      if (idx < 0) {
        if (!discarding && remainder.length > MAX_LINE_CHARS) {
          send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Message too large' } })
          discarding = true
          remainder = ''
        }
        break
      }
      const line = remainder.slice(0, idx)
      remainder = remainder.slice(idx + 1)
      if (discarding) {
        discarding = false
        continue
      }
      if (line.length > MAX_LINE_CHARS) {
        send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Message too large' } })
        continue
      }
      enqueueLine(line)
    }
  }
  for await (const chunk of process.stdin) {
    feed(typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true }))
  }
  feed(decoder.decode())
  if (!discarding && remainder.trim()) enqueueLine(remainder)
  await queue
  return 0
}
