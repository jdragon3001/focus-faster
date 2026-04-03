/**
 * Shared test helpers for integration tests.
 *
 * Each call to createTestApp() creates a fresh in-memory database so
 * tests remain isolated even when run in the same process.
 *
 * Rate limiter state is module-level, so every helper function accepts
 * an optional `ip` parameter — pass a unique IP per test to avoid
 * consuming the auth rate-limit window shared across tests.
 */
import { initDatabase } from '../src/db/connection.js';
import { setJwtSecret } from '../src/lib/config.js';
import { createApp } from '../src/app.js';
import type { Hono } from 'hono';
import type { AppEnv } from '../src/types.js';

export interface TestContext {
  app: Hono<AppEnv>;
  accessToken: string;
  refreshToken: string;
  userId: string;
  email: string;
}

let _ipCounter = 1;

/** Returns a unique fake IP so each test gets a clean rate-limit bucket. */
export function uniqueIp(): string {
  return `10.0.${Math.floor(_ipCounter / 255)}.${_ipCounter++ % 255 || 1}`;
}

/**
 * Create a fresh in-memory database, configure JWT secret, build the Hono
 * app, register a test user, and return everything callers need.
 */
export async function createTestApp(ip?: string): Promise<TestContext> {
  initDatabase(':memory:');
  setJwtSecret('test-secret');

  const app = createApp('*');
  const testIp = ip ?? uniqueIp();

  const res = await app.request('/auth/register', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-forwarded-for': testIp,
    },
    body: JSON.stringify({
      email: `test-${Date.now()}-${Math.random()}@example.com`,
      password: 'password123',
      displayName: 'Test User',
    }),
  });

  if (res.status !== 201) {
    throw new Error(`Test setup: register failed with ${res.status}: ${await res.text()}`);
  }

  const body = (await res.json()) as {
    success: boolean;
    data: { user: { id: string; email: string }; accessToken: string; refreshToken: string };
  };

  return {
    app,
    accessToken: body.data.accessToken,
    refreshToken: body.data.refreshToken,
    userId: body.data.user.id,
    email: body.data.user.email,
  };
}

/** Convenience: make an authenticated JSON request. */
export function authHeaders(accessToken: string, ip?: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${accessToken}`,
    'x-forwarded-for': ip ?? uniqueIp(),
  };
}

/** Convenience: JSON body helper. */
export function jsonBody(payload: unknown): string {
  return JSON.stringify(payload);
}
