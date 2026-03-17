import { defineConfig } from 'vite';
import path from 'node:path';

export default defineConfig({
  root: './src/app',
  build: {
    outDir: path.resolve(__dirname, '.vite/renderer/app_window'),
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
