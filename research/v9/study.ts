/** Choose a frozen panel, local ranking policy and shared reader together. */
import assert from 'node:assert/strict'
import { focusedRead, structuredRead } from '../../src/structured.ts'
import { freshOrder } from '../v10/panel.ts'
import { conciseReader } from '../v10/reader.ts'
import { compactReader } from '../v11/reader.ts'
import { reader } from './input.ts'
import { order } from './tasks.ts'

export type Study = 'v9' | 'v10' | 'v11'

export function protocol(root: string, study: string) {
  assert(study === 'v9' || study === 'v10' || study === 'v11')
  return {
    study: study as Study,
    histories: study === 'v9' ? order(root) : freshOrder(root, study),
    reader: study === 'v11' ? compactReader : study === 'v10' ? conciseReader : reader,
    local: study === 'v11' ? focusedRead : study === 'v10' ? structuredRead : undefined,
  }
}
