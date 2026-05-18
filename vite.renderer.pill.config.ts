import { defineConfig } from 'vite';
import path from 'node:path';

export default defineConfig({
  root: './src/pill',
  build: {
    outDir: path.resolve(__dirname, '.vite/renderer/pill_window'),
    emptyOutDir: true,
  },
  resolve: {
    alias: {
      '@shared': '/src/shared',
      '@lib': '/src/lib',
    },
  },
  esbuild: {
    jsx: 'automatic',
  },
});
