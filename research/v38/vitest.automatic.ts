import { defineConfig } from 'vitest/config'

/** Explicit opt-in only. */
export default defineConfig({ test: { include: ['research/v38/automatic.live.ts'], testTimeout: 1200000 } })
