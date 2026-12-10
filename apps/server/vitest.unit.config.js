import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.js'],
    exclude: ['test/**'],
    coverage: {
      reporter: ['text', 'lcov'],
    },
  },
});
