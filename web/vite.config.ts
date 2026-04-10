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
      '/auth': 'http://localhost:3002',
      '/tasks': 'http://localhost:3002',
      '/substeps': 'http://localhost:3002',
      '/sessions': 'http://localhost:3002',
      '/logs': 'http://localhost:3002',
      '/groups': 'http://localhost:3002',
      '/audio': 'http://localhost:3002',
      '/events': 'http://localhost:3002',
      '/settings': 'http://localhost:3002',
      '/health': 'http://localhost:3002',
    },
  },
  build: {
    outDir: 'dist',
  },
});
