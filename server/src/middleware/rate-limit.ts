import { createMiddleware } from 'hono/factory';
import { HTTPException } from 'hono/http-exception';
import type { AppEnv } from '../types.js';

interface SlidingWindowEntry {
  timestamps: number[];
}

const windows = new Map<string, SlidingWindowEntry>();

// Cleanup stale entries every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of windows) {
    entry.timestamps = entry.timestamps.filter((t) => now - t < 60_000);
    if (entry.timestamps.length === 0) {
      windows.delete(key);
    }
  }
}, 5 * 60_000);

function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = windows.get(key) ?? { timestamps: [] };

  // Remove timestamps outside the window
  entry.timestamps = entry.timestamps.filter((t) => now - t < windowMs);

  if (entry.timestamps.length >= maxRequests) {
    windows.set(key, entry);
    return false;
  }

  entry.timestamps.push(now);
  windows.set(key, entry);
  return true;
}

function getClientIp(c: { req: { header: (name: string) => string | undefined } }): string {
  return c.req.header('x-forwarded-for')?.split(',')[0]?.trim()
    ?? c.req.header('x-real-ip')
    ?? 'unknown';
}

/**
 * Rate limiter for auth endpoints: 5 requests per minute per IP.
 */
export const authLimiter = () =>
  createMiddleware<AppEnv>(async (c, next) => {
    const ip = getClientIp(c);
    const key = `auth:${ip}`;

    if (!checkRateLimit(key, 5, 60_000)) {
      throw new HTTPException(429, { message: 'Too many requests. Please try again later.' });
    }

    await next();
  });

/**
 * General API rate limiter: 120 requests per minute per IP.
 */
export const apiLimiter = () =>
  createMiddleware<AppEnv>(async (c, next) => {
    const ip = getClientIp(c);
    const key = `api:${ip}`;

    if (!checkRateLimit(key, 120, 60_000)) {
      throw new HTTPException(429, { message: 'Rate limit exceeded. Please slow down.' });
    }

    await next();
  });
