/** Zero-dependency /v1/embeddings client and SQLite BLOB vector cache for cross-language recall. */
import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { cancelResponse, warn } from './core/diagnostics.ts'
import type { EmbeddingEndpoint } from './config.ts'
import type { Note } from './store.ts'

const MAX_INPUT_BYTES = 65536
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024
const MAX_SYNC_PER_TURN = 16
const MIN_DIM = 8
const MAX_DIM = 8192

const sha = (text: string) => createHash('sha256').update(text).digest('hex')

/** L2-normalize a numeric embedding into Float32Array. Returns undefined on invalid shape. */
export function normalizeVector(raw: unknown): Float32Array | undefined {
  if (!Array.isArray(raw) || raw.length < MIN_DIM || raw.length > MAX_DIM) return undefined
  const vec = new Float32Array(raw.length)
  let normSq = 0
  for (let i = 0; i < raw.length; i++) {
    const val = raw[i]
    if (typeof val !== 'number' || !Number.isFinite(val)) return undefined
    vec[i] = val
    normSq += val * val
  }
  if (!(normSq > 0)) return undefined
  const inv = 1 / Math.sqrt(normSq)
  for (let i = 0; i < vec.length; i++) vec[i] = vec[i]! * inv
  return vec
}

/** Encode a Float32Array into compact little-endian bytes for SQLite STRICT BLOB storage. */
export function packVector(vec: Float32Array): Uint8Array {
  const bytes = new Uint8Array(vec.byteLength)
  const view = new DataView(bytes.buffer)
  for (let i = 0; i < vec.length; i++) view.setFloat32(i * 4, vec[i]!, true)
  return bytes
}

/** Decode a little-endian Float32 BLOB back to number[] for ranking dot products. */
export function unpackVector(blob: unknown): number[] | undefined {
  if (!(blob instanceof Uint8Array) || blob.byteLength < MIN_DIM * 4 || blob.byteLength > MAX_DIM * 4 || (blob.byteLength & 3) !== 0) {
    return undefined
  }
  const dims = blob.byteLength >> 2
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength)
  const out = new Array<number>(dims)
  for (let i = 0; i < dims; i++) {
    const val = view.getFloat32(i * 4, true)
    if (!Number.isFinite(val)) return undefined
    out[i] = val
  }
  return out
}

/** Send one OpenAI-compatible POST /v1/embeddings batch within tight byte and time limits. */
export async function encodeTexts(
  endpoint: EmbeddingEndpoint,
  texts: readonly string[],
  budget: AbortSignal,
): Promise<(Float32Array | undefined)[] | undefined> {
  if (!texts.length) return []
  const payload = JSON.stringify({ model: endpoint.model, input: texts })
  if (Buffer.byteLength(payload) > MAX_INPUT_BYTES) return undefined
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (endpoint.apiKeyEnv) {
    const token = process.env[endpoint.apiKeyEnv]?.trim()
    if (!token) return undefined
    headers.authorization = `Bearer ${token}`
  }
  const response = await fetch(endpoint.url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.any([budget, AbortSignal.timeout(4000)]),
    headers,
    body: payload,
  })
  if (!response.ok || !response.body) {
    await cancelResponse(response.body)
    return undefined
  }
  const chunks: Uint8Array[] = []
  let total = 0
  const reader = response.body.getReader()
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > MAX_RESPONSE_BYTES) return undefined
      chunks.push(value)
    }
  } finally {
    await cancelResponse(reader)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return undefined
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
  const rows = (parsed as { data?: unknown }).data
  if (!Array.isArray(rows)) return undefined
  const result = new Array<Float32Array | undefined>(texts.length)
  for (let i = 0; i < rows.length; i++) {
    const item = rows[i] as { index?: unknown; embedding?: unknown } | undefined
    if (!item || typeof item !== 'object') continue
    const idx = typeof item.index === 'number' && Number.isSafeInteger(item.index) ? item.index : i
    if (idx < 0 || idx >= texts.length) continue
    result[idx] = normalizeVector(item.embedding)
  }
  return result
}

export function ensureNoteVectorsTable(db: DatabaseSync) {
  db.exec('CREATE TABLE IF NOT EXISTS note_vectors (project TEXT, key TEXT, model TEXT, digest TEXT, vector BLOB, PRIMARY KEY (project, key)) STRICT')
}

export interface NoteVectors {
  queryVector: number[]
  byKey: ReadonlyMap<string, number[]>
  cache: (validKeys: ReadonlySet<string>) => void
}

/** Fetch vectors without holding a database transaction or mutating persisted notes. */
export async function embedNotes(
  db: DatabaseSync,
  project: string,
  notes: readonly Note[],
  endpoint: EmbeddingEndpoint,
  query: string,
  budget: AbortSignal,
): Promise<NoteVectors | undefined> {
  if (!notes.length || !query.trim()) return

  const cached = new Map<string, { digest: string; vector: number[] }>()
  try {
    const hasTable = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='note_vectors'").get())
    if (hasTable) {
      for (const row of db.prepare('SELECT key, model, digest, vector FROM note_vectors WHERE project = ?').iterate(project)) {
        if (row.model !== endpoint.model || typeof row.key !== 'string' || typeof row.digest !== 'string') continue
        const unpacked = unpackVector(row.vector)
        if (unpacked) cached.set(row.key, { digest: row.digest, vector: unpacked })
      }
    }
  } catch (error) {
    warn('vector cache', error)
    return
  }

  const missing: { note: Note; text: string; digest: string }[] = []
  const byKey = new Map<string, number[]>()
  for (const note of notes) {
    // The URL is already normalized by the config loader. Keep it out of the cache in plaintext.
    const dig = sha(JSON.stringify([endpoint.url, note.quote]))
    const hit = cached.get(note.key)
    if (hit && hit.digest === dig) {
      byKey.set(note.key, hit.vector)
    } else if (missing.length < MAX_SYNC_PER_TURN) {
      missing.push({ note, text: `${note.key}: ${note.quote}`, digest: dig })
    }
  }

  try {
    const batch = [query, ...missing.map(m => m.text)]
    const encoded = await encodeTexts(endpoint, batch, budget)
    const qRaw = encoded?.[0]
    if (!qRaw) {
      warn('embeddings')
      return
    }
    const queryVector = Array.from(qRaw)
    const dim = queryVector.length

    const newlyEncoded: { key: string; digest: string; blob: Uint8Array }[] = []
    for (let i = 0; i < missing.length; i++) {
      const vec = encoded[i + 1]
      if (!vec || vec.length !== dim) continue
      const item = missing[i]!
      const arr = Array.from(vec)
      byKey.set(item.note.key, arr)
      newlyEncoded.push({ key: item.note.key, digest: item.digest, blob: packVector(vec) })
    }

    return {
      queryVector, byKey,
      cache(validKeys) {
        const pending = newlyEncoded.filter(row => validKeys.has(row.key))
        if (!pending.length) return
        ensureNoteVectorsTable(db)
        const upsert = db.prepare('INSERT OR REPLACE INTO note_vectors (project, key, model, digest, vector) VALUES (?, ?, ?, ?, ?)')
        for (const row of pending) upsert.run(project, row.key, endpoint.model, row.digest, row.blob)
      },
    }
  } catch (error) {
    warn('embeddings', error)
    return undefined
  }
}
