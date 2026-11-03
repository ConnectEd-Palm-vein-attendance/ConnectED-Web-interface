import { defineConfig } from 'vitest/config'

// Unit and integration tests for the report's test cases TC-10 to TC-15 (Chapter 5, Table 5.8).
// Tests live in tests/, outside src/, so the app's `tsc -b` build does not type-check them.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
    testTimeout: 30_000,
  },
})
