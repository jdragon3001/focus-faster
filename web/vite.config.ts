import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/auth': 'http://localhost:3000',
      '/tasks': 'http://localhost:3000',
      '/substeps': 'http://localhost:3000',
      '/sessions': 'http://localhost:3000',
      '/logs': 'http://localhost:3000',
      '/groups': 'http://localhost:3000',
      '/audio': 'http://localhost:3000',
      '/events': 'http://localhost:3000',
      '/settings': 'http://localhost:3000',
      '/health': 'http://localhost:3000',
    },
  },
  build: {
    outDir: 'dist',
  },
});
