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
      '/voice': 'http://localhost:3002',
      '/events': {
        target: 'http://localhost:3002',
        // SSE requires streaming. Two things are needed:
        // 1. Tell the upstream not to use gzip/deflate (Accept-Encoding: identity)
        //    so the response is never compressed — compression requires buffering
        //    the full body first, which defeats SSE.
        // 2. In the proxyRes handler, strip any Content-Encoding that might have
        //    slipped through and ensure the headers mark this as an SSE stream,
        //    so Vite's own compression middleware skips it (it checks Cache-Control
        //    and Content-Type before deciding whether to compress).
        headers: { 'Accept-Encoding': 'identity' },
        configure: (proxy) => {
          proxy.on('proxyRes', (proxyRes) => {
            proxyRes.headers['content-type'] = 'text/event-stream';
            proxyRes.headers['cache-control'] = 'no-cache';
            proxyRes.headers['x-accel-buffering'] = 'no';
            delete proxyRes.headers['content-encoding'];
          });
        },
      },
      '/settings': 'http://localhost:3002',
      '/reports': 'http://localhost:3002',
      '/health': 'http://localhost:3002',
    },
  },
  build: {
    outDir: 'dist',
  },
});
