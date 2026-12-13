/** Compare public raw-message retrieval on a common BGE index. Never send dialogue to an API. */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { createRequire } from 'node:module'
import path from 'node:path'
import { loadEncoder, rank } from '../src/retrieval.ts'

const [root, assets, dependencies, ...indices] = process.argv.slice(2)
function* samples() {
  const file = path.join(root, 'inputs.json')
  if (fs.existsSync(file)) {
    yield* JSON.parse(fs.readFileSync(file, 'utf8')).entries()
    return
  }
  for (const name of fs.readdirSync(root, { encoding: 'utf8' })) {
    const match = /^input-(\d+)\.json$/.exec(name)
    if (match && (!indices.length || indices.includes(match[1]))) {
      yield [Number(match[1]), JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'))]
    }
  }
}
const home = fs.mkdtempSync(path.resolve(root, 'local-'))
Object.assign(process.env, { MEM0_TELEMETRY: 'false', MEM0_DIR: home, HOME: home, USERPROFILE: home })
const require = createRequire(path.resolve(dependencies, 'package.json'))
const { Memory } = require('mem0ai/oss')
if (process.env.MINDMEM_RANK_BACKGROUND === '1') {
  os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL)
  const { env } = await import('onnxruntime-web')
  env.wasm.numThreads = 1
}
const bge = await loadEncoder(path.resolve(assets))
assert(bge)
try {
  for (const [index, sample] of samples()) {
    if (indices.length && !indices.includes(String(index))) continue
    const output = path.join(root, 'ranking-' + index + '.json')
    if (fs.existsSync(output)) continue
    const userId = 'history-' + index
    const vectors = new Map()
    async function encode(text) {
      if (!vectors.has(text)) vectors.set(text, await bge.encode(text))
      return vectors.get(text)
    }
    const model = { embedQuery: encode, embedDocuments: async texts => Promise.all(texts.map(encode)) }
    const mem = new Memory({
      embedder: { provider: 'langchain', config: { model, embeddingDims: 512 } },
      llm: { provider: 'lmstudio', config: { baseURL: 'http://127.0.0.1:1/v1' } },
      vectorStore: { provider: 'memory', config: { dimension: 512, dbPath: path.join(home, userId + '.db'), collectionName: userId } },
      disableHistory: true,
    })
    const entries = []
    const ids = new Map()
    for (const [i, cue] of sample.history.entries()) {
      const key = String(i + 1)
      const { results } = await mem.add(cue, { userId, infer: false, metadata: { key } })
      assert.equal(results.length, 1)
      assert.equal(results[0].memory, cue)
      assert(!ids.has(results[0].id))
      ids.set(results[0].id, key)
      entries.push({ key, cue, vector: await encode(cue) })
    }
    console.log(userId, entries.length, 'acknowledged')
    const rows = {}
    for (const [stem, query] of Object.entries(sample.queries)) {
      const { results } = await mem.search(query, { filters: { user_id: userId }, topK: 20 })
      const mem0 = results.map(item => {
        const key = ids.get(item.id)
        assert(key)
        assert.equal(sample.history[Number(key) - 1], item.memory)
        return key
      })
      const mindmem = rank(query, entries, await encode(query), 20).map(item => item.key)
      rows[stem] = { mindmem, mem0 }
    }
    fs.writeFileSync(output, JSON.stringify(rows), { flag: 'wx' })
    console.log(userId, Object.keys(rows).length, 'ranked')
  }
} finally {
  await bge.close()
}
