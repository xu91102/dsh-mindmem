import { dirname } from 'node:path'

/** npm compiles to dist/*.js. Source hooks and DSH's .mjs bundles sit alongside their assets. */
export const root = import.meta.filename.endsWith('.js') ? dirname(import.meta.dirname) : import.meta.dirname
