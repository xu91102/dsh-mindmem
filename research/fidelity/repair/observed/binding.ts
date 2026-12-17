/** Give the isolated, whole-release worker the same profile and source checks used by the DSH host. */
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { digest, loadProfile, source, type Edit, type Profile } from '../../../../plugins/mindmem/check.ts'
import { splitLines } from '../../../../src/repair.ts'
import type { InspectionProfile } from '../../../../src/checker.ts'

/** Keep the test outside the project and bind only its profile hash to the logged receipt. */
export function bindCheck(path: string, settings: Profile, file: string): InspectionProfile {
  writeFileSync(path, JSON.stringify(settings), { mode: 0o600 })
  const profile = loadProfile(path, settings.root)
  if (source(profile) !== file) throw Error('Source does not match the checked release')
  return { path, check: digest(JSON.stringify(profile)), content: digest(file) }
}

/** Mirror the worker's LF serialization. The worker independently hashes the exact bytes it executes. */
export function checkedCandidate(file: string, edit: Edit) {
  const lines = splitLines(file)
  assert(edit.first > 0 && edit.last >= edit.first && edit.last <= lines.length)
  lines.splice(edit.first - 1, edit.last - edit.first + 1, ...splitLines(edit.replacement))
  return digest(lines.join('\n') + '\n')
}
