import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { createMiddleware } from 'hono/factory';
import { HTTPException } from 'hono/http-exception';
import { verifyAccessToken } from '../services/auth.js';
import { getJwtSecret } from '../lib/config.js';
import { onUserEvent } from '../lib/events.js';
import type { AppEnv } from '../types.js';

const events = new Hono<AppEnv>();

/**
 * SSE-compatible auth: supports both Authorization header and ?token= query param.
 * The browser EventSource API doesn't support custom headers, and fetch-based SSE
 * clients may also prefer query param auth for simplicity.
 */
const sseAuth = () =>
  createMiddleware<AppEnv>(async (c, next) => {
    // Try Authorization header first
    const authHeader = c.req.header('Authorization');
    let token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;

    // Fall back to query param
    if (!token) {
      token = c.req.query('token') ?? null;
    }

    if (!token) {
      throw new HTTPException(401, { message: 'Authentication required' });
    }

    try {
      const payload = await verifyAccessToken(token, getJwtSecret());
      c.set('userId', payload.sub);
    } catch {
      throw new HTTPException(401, { message: 'Invalid or expired token' });
    }

    await next();
  });

events.use('*', sseAuth());

// GET /events/stream — SSE endpoint for real-time push notifications
events.get('/stream', (c) => {
  const userId = c.get('userId');

  return streamSSE(c, async (stream) => {
    let eventId = 0;

    // Send initial connection confirmation
    await stream.writeSSE({
      event: 'connected',
      data: JSON.stringify({ userId, timestamp: Date.now() }),
      id: String(eventId++),
    });

    // Subscribe to events for this user
    const unsubscribe = onUserEvent(userId, async (event) => {
      try {
        await stream.writeSSE({
          event: event.type,
          data: JSON.stringify(event.data),
          id: String(eventId++),
        });
      } catch {
        // Client disconnected — cleanup happens via onAbort
      }
    });

    // Clean up when client disconnects
    stream.onAbort(() => {
      unsubscribe();
    });

    // Keep connection alive with periodic pings
    while (true) {
      await stream.sleep(30_000);
      try {
        await stream.writeSSE({ event: 'ping', data: '', id: String(eventId++) });
      } catch {
        break; // Client disconnected
      }
    }
  });
});

export default events;
