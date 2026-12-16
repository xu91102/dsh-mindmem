import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect } from 'vitest'
import { casesFor, execute, prepare } from '../research/fidelity/projects.ts'

it('uses the same isolated project inputs across arms and checks actual command outputs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mindmem-cases-'))
  try {
    const tasks = casesFor('pilot')
    expect(tasks).toEqual(casesFor('pilot'))
    expect(new Set(tasks.map(c => c.module)).size).toBe(12)
    for (const c of tasks.slice(0, 4)) {
      prepare(dir, c, false)
      expect(execute(dir, c, c.before, false).pass).toBe(true)
      expect(execute(dir, c, (c.before + 1) % 4, false).pass).toBe(false)
      expect(() => execute(dir, c, 5, false)).toThrow()
      prepare(dir, c, true)
      expect(execute(dir, c, c.after, true).pass).toBe(true)
      if (c.before !== c.after) expect(execute(dir, c, c.before, true).pass).toBe(false)
    }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
