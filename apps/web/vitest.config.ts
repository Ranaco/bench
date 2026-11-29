import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      // Every solve of every test is checked against the plain solver, as the engine's own tests are.
      setupFiles: ['../../packages/engine/test/checkSolves.ts'],
      // A stylesheet a test asks for as text (`?raw`) is given as it's written; any other is left out, as ever.
      css: { include: [/\.css\?raw$/] },
    },
  }),
);
