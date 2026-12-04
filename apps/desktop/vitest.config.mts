import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/main/**/*.test.ts', 'src/shared/**/*.test.ts', 'src/renderer/**/*.test.ts'],
    // SQLite native-addon startup can exceed the 5s default on loaded Windows
    // runners. Keep a bounded timeout and reduce worker contention in CI.
    testTimeout: 15_000,
    hookTimeout: 15_000,
    ...(process.env.CI ? { maxWorkers: 4 } : {}),
  },
})
