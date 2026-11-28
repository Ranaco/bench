import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Every solve of every test is checked against the plain solver (see test/checkSolves.ts).
  test: { setupFiles: ['./test/checkSolves.ts'] },
});
