import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'node:path';

// og:url / og:image are the only absolute URLs on the page — link scrapers fetch
// index.html off-host and cannot resolve relative paths. On Vercel this needs no
// configuration: VITE_VERCEL_PROJECT_PRODUCTION_URL is injected automatically
// (stable production domain, set even on preview deploys) as long as
// "Automatically expose System Environment Variables" is enabled. It carries no
// protocol scheme, so we prepend https://. VITE_SITE_URL is the manual override
// for local dev or non-Vercel hosting.
function resolveSiteUrl(env: Record<string, string>): string {
  const explicit = env.VITE_SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, '');

  const vercelDomain = env.VITE_VERCEL_PROJECT_PRODUCTION_URL?.trim();
  return vercelDomain ? `https://${vercelDomain.replace(/\/+$/, '')}` : '';
}

function siteUrlPlugin(siteUrl: string, isBuild: boolean): Plugin {
  return {
    name: 'focus-site-url',
    buildStart() {
      if (isBuild && !siteUrl) {
        // Otherwise og:url ships empty and link previews break silently.
        this.warn(
          'No site URL resolved — og:url/og:image will be empty. Enable "Automatically expose System Environment Variables" in Vercel, or set VITE_SITE_URL.'
        );
      }
    },
    transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', siteUrl),
  };
}

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, __dirname, 'VITE_');

  return {
    plugins: [
      react(),
      tailwindcss(),
      siteUrlPlugin(resolveSiteUrl(env), command === 'build'),
    ],
    resolve: {
      alias: {
        '@': resolve(__dirname, 'src'),
      },
    },
    server: {
      port: 5173,
    },
    build: {
      outDir: 'dist',
    },
  };
});
