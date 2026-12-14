import { resolve } from 'node:path';
import { defineConfig } from 'vite';

/**
 * Bench Hologram's page (hologram.html, src/hologram), built on its own for the phone app to carry
 * (apps/hologram): relative paths, since the app serves it from its own files. `HOLOGRAM_OUT` says where it goes;
 * without it, dist-hologram here. (Plain JavaScript: a TypeScript config would need this folder's tsconfig.json
 * changed, and any change to that reloads every open Bench tab.)
 */
export default defineConfig({
  base: './',
  build: {
    outDir: process.env.HOLOGRAM_OUT ?? resolve(import.meta.dirname, 'dist-hologram'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
    rolldownOptions: { input: resolve(import.meta.dirname, 'hologram.html') },
  },
  assetsInclude: ['**/*.glb'],
});
