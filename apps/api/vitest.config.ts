import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    testTimeout: 240000,
    hookTimeout: 60000,
    pool: 'forks',
    singleFork: true,
  },
});
