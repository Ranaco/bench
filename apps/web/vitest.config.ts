import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

export default mergeConfig(
  viteConfig,
  defineConfig({
    // Every solve of every test is checked against the plain solver, as the engine's own tests are.
    test: { setupFiles: ['../../packages/engine/test/checkSolves.ts'] },
  }),
);
