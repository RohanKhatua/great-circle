import { defineConfig } from 'vitest/config';

// Tests cover the pure modules (geodesy, ETOPS, block time, search, URL
// state), so they run in plain Node.
export default defineConfig({
  test: { include: ['test/**/*.test.ts'] },
});
