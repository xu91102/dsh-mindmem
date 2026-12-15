/** Choose a frozen panel, local ranking policy and shared reader together. */
import assert from 'node:assert/strict'
import { contextualRead, efficientRead, focusedRead, structuredRead } from '../../src/structured.ts'
import { freshOrder } from '../v10/panel.ts'
import { conciseReader } from '../v10/reader.ts'
import { compactReader } from '../v11/reader.ts'
import { preciseReader } from '../v12/reader.ts'
import { preciseReader as v13Reader } from '../v13/reader.ts'
import { reader } from './input.ts'
import { order } from './tasks.ts'

const protocols = {
  v9: { reader, local: undefined },
  v10: { reader: conciseReader, local: structuredRead },
  v11: { reader: compactReader, local: focusedRead },
  v12: { reader: preciseReader, local: efficientRead },
  v13: { reader: v13Reader, local: contextualRead },
}

export type Study = keyof typeof protocols

export function protocol(root: string, version: string) {
  assert(Object.hasOwn(protocols, version))
  const study = version as Study
  return {
    study,
    histories: study === 'v9' ? order(root) : freshOrder(root, study),
    ...protocols[study],
  }
}
