import { defineConfig } from 'vitest/config';

// Two projects so Kiro hooks can run only the property suite on engine saves.
//   npm test          -> unit + pbt
//   npm run test:pbt  -> tests/property/** only
export default defineConfig({
  test: {
    passWithNoTests: true,
    projects: [
      {
        test: {
          name: 'unit',
          environment: 'node',
          include: ['tests/unit/**/*.test.ts', 'tests/scene/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'pbt',
          environment: 'node',
          include: ['tests/property/**/*.test.ts'],
          testTimeout: 60_000,
        },
      },
    ],
  },
});
