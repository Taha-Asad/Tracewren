import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`. Requires Vite 8, which ships this option.
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.spec.ts', '../web/src/**/*.spec.ts'],
    setupFiles: ['./test/setup/no-live-smtp.ts'],
    // Tests that build a Nest module take over 5 s when the machine is busy; the web suite has the same limit.
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['**/*.spec.ts'],
    },
  },
});
