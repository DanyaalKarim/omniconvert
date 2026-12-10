import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.js'],
    // Database tests may run against a remote database, where each round trip is slow.
    testTimeout: 30000,
    hookTimeout: 120000,
  },
});
