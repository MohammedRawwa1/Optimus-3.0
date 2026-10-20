import { defineConfig } from 'vitest/config';

/**
 * The eval corpus is a separate suite from the unit tests: it drives real
 * subsystems with injected faults and asserts user-visible outcomes. Keeping it
 * in its own config means `pnpm test` stays fast and `pnpm evals` can gate CI
 * independently.
 */
export default defineConfig({
  test: {
    name: 'evals',
    include: ['evals/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
