import { defineConfig } from 'vitest/config'

/** Separate entry point to keep the normal test suite keyless. */
export default defineConfig({ test: { include: ['research/scenarios.live.ts'], testTimeout: 1200000 } })
