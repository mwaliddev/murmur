import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/integration/**/*.test.js'],
    hookTimeout: 120_000,
    testTimeout: 30_000,
    coverage: {
      reporter: ['text', 'lcov'],
    },
  },
});
