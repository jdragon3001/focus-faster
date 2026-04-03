import { createMiddleware } from 'hono/factory';
import { HTTPException } from 'hono/http-exception';
import { verifyAccessToken } from '../services/auth.js';
import { getJwtSecret } from '../lib/config.js';
import type { AppEnv } from '../types.js';

export const authMiddleware = () =>
  createMiddleware<AppEnv>(async (c, next) => {
    const authHeader = c.req.header('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      throw new HTTPException(401, { message: 'Missing or invalid Authorization header' });
    }

    const token = authHeader.slice(7);

    try {
      const payload = await verifyAccessToken(token, getJwtSecret());
      c.set('userId', payload.sub);
    } catch {
      throw new HTTPException(401, { message: 'Invalid or expired token' });
    }

    await next();
  });
