import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import {
  hashPassword,
  verifyPassword,
  generateAccessToken,
  generateRefreshToken,
  saveRefreshToken,
  validateRefreshToken,
  revokeRefreshToken,
  revokeAllUserRefreshTokens,
  createUser,
  getUserByEmail,
  getUserById,
  createDefaultGroup,
} from '../services/auth.js';
import { authMiddleware } from '../middleware/auth.js';
import { authLimiter } from '../middleware/rate-limit.js';
import { getJwtSecret } from '../lib/config.js';
import type { AppEnv } from '../types.js';

const auth = new Hono<AppEnv>();

// POST /auth/register
auth.post('/register', authLimiter(), async (c) => {
  const body = await c.req.json<{ email?: string; password?: string; displayName?: string }>();

  if (!body.email || !body.password) {
    throw new HTTPException(400, { message: 'Email and password are required' });
  }

  const email = body.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HTTPException(400, { message: 'Invalid email format' });
  }

  if (body.password.length < 8) {
    throw new HTTPException(400, { message: 'Password must be at least 8 characters' });
  }
  if (body.password.length > 256) {
    throw new HTTPException(400, { message: 'Password must be 256 characters or fewer' });
  }

  // Check if user already exists — generic message to prevent email enumeration
  const existing = getUserByEmail(email);
  if (existing) {
    throw new HTTPException(409, { message: 'Unable to create account. Please try a different email.' });
  }

  // Create user
  const passwordHash = await hashPassword(body.password);
  const user = createUser(email, passwordHash, body.displayName?.trim());

  // Create default group
  createDefaultGroup(user.id);

  // Issue tokens
  const accessToken = await generateAccessToken(user.id, user.email, getJwtSecret());
  const { token: refreshToken, record } = generateRefreshToken(user.id);
  saveRefreshToken(record);

  return c.json({
    success: true,
    data: {
      user: { id: user.id, email: user.email, displayName: user.display_name },
      accessToken,
      refreshToken,
    },
  }, 201);
});

// POST /auth/login
auth.post('/login', authLimiter(), async (c) => {
  const body = await c.req.json<{ email?: string; password?: string }>();

  if (!body.email || !body.password) {
    throw new HTTPException(400, { message: 'Email and password are required' });
  }

  const user = getUserByEmail(body.email.trim());
  if (!user) {
    // Use same error message to prevent email enumeration
    throw new HTTPException(401, { message: 'Invalid email or password' });
  }

  const valid = await verifyPassword(body.password, user.password_hash);
  if (!valid) {
    throw new HTTPException(401, { message: 'Invalid email or password' });
  }

  // Issue tokens
  const accessToken = await generateAccessToken(user.id, user.email, getJwtSecret());
  const { token: refreshToken, record } = generateRefreshToken(user.id);
  saveRefreshToken(record);

  return c.json({
    success: true,
    data: {
      user: { id: user.id, email: user.email, displayName: user.display_name },
      accessToken,
      refreshToken,
    },
  });
});

// POST /auth/refresh
auth.post('/refresh', authLimiter(), async (c) => {
  const body = await c.req.json<{ refreshToken?: string }>();

  if (!body.refreshToken) {
    throw new HTTPException(400, { message: 'Refresh token is required' });
  }

  const tokenRecord = validateRefreshToken(body.refreshToken);
  if (!tokenRecord) {
    throw new HTTPException(401, { message: 'Invalid or expired refresh token' });
  }

  // Revoke the old token (rotation)
  revokeRefreshToken(tokenRecord.id);

  const user = getUserById(tokenRecord.user_id);
  if (!user) {
    throw new HTTPException(401, { message: 'User not found' });
  }

  // Issue new token pair
  const accessToken = await generateAccessToken(user.id, user.email, getJwtSecret());
  const { token: newRefreshToken, record } = generateRefreshToken(user.id);
  saveRefreshToken(record);

  return c.json({
    success: true,
    data: {
      accessToken,
      refreshToken: newRefreshToken,
    },
  });
});

// POST /auth/logout
auth.post('/logout', authLimiter(), async (c) => {
  const body = await c.req.json<{ refreshToken?: string }>();

  if (body.refreshToken) {
    const tokenRecord = validateRefreshToken(body.refreshToken);
    if (tokenRecord) {
      revokeRefreshToken(tokenRecord.id);
    }
  }

  return c.json({ success: true });
});

// POST /auth/logout-all — revoke all refresh tokens for the current user
auth.post('/logout-all', authMiddleware(), async (c) => {
  const userId = c.get('userId');
  revokeAllUserRefreshTokens(userId);
  return c.json({ success: true });
});

// GET /auth/me (requires auth)
auth.get('/me', authMiddleware(), async (c) => {
  const userId = c.get('userId');
  const user = getUserById(userId);

  if (!user) {
    throw new HTTPException(404, { message: 'User not found' });
  }

  return c.json({
    success: true,
    data: {
      id: user.id,
      email: user.email,
      displayName: user.display_name,
    },
  });
});

export default auth;
