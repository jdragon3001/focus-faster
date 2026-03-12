import { defineConfig } from 'vite';

export default defineConfig({
  root: './src/overlay',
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
