// Origins allowed to call these functions from a browser. Comma-separated env var
// lets each deployment (prod web, local dev, preview) configure its own list without
// a code change. Native apps (iOS, Electron main process) send no Origin header at
// all, so they're unaffected by this allowlist either way.
const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:3000',
];

function getAllowedOrigins(): string[] {
  const fromEnv = Deno.env.get('ALLOWED_ORIGINS');
  if (!fromEnv) return DEFAULT_ALLOWED_ORIGINS;
  return fromEnv.split(',').map((o) => o.trim()).filter(Boolean);
}

export function getCorsHeaders(origin: string | null): Record<string, string> {
  const allowed = getAllowedOrigins();
  // No Origin header = native app / server-to-server call, not a browser — nothing to restrict.
  // Origin present and allowlisted = echo it back. Otherwise fall back to the first
  // allowlisted origin so the browser's own CORS check blocks the response from being read.
  const allowOrigin = !origin ? '*' : allowed.includes(origin) ? origin : allowed[0];
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Vary': 'Origin',
  };
}
