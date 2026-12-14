/** Prepare one reusable local index with the same compact scorer the plugin uses. */
import { localVectors, compactQuery, prepareSemantic, queryViews } from '../src/semantic.ts'

/** Encode the full history at build time. Only the question is embedded at lookup. */
export async function prepare<T extends { quote: string; session: string }>(entries: T[], port: number) {
  const encode = (texts: string[]) => localVectors(port, texts, AbortSignal.timeout(180000))
  const vectors = await encode(entries.map(row => row.quote))
  const rank = prepareSemantic(entries, vectors, undefined, true)
  return async (task: string, limit: number) => {
    const query = compactQuery(await encode(queryViews(task, entries)))
    return rank(task, query, limit)
  }
}
