import { randomUUID, randomBytes, createHash } from 'node:crypto';
import bcrypt from 'bcrypt';
import { sign, verify } from 'hono/jwt';
import { getDb } from '../db/connection.js';
import type { User, RefreshToken } from '../types.js';

const BCRYPT_ROUNDS = 12;
const ACCESS_TOKEN_EXPIRY = 15 * 60; // 15 minutes in seconds
const REFRESH_TOKEN_EXPIRY_DAYS = 30;

// ---------- Password ----------

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

// ---------- JWT ----------

export async function generateAccessToken(userId: string, email: string, secret: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return sign(
    {
      sub: userId,
      email,
      iat: now,
      exp: now + ACCESS_TOKEN_EXPIRY,
    },
    secret,
    'HS256',
  );
}

export async function verifyAccessToken(token: string, secret: string): Promise<{ sub: string; email: string }> {
  const payload = await verify(token, secret, 'HS256');
  return { sub: payload.sub as string, email: payload.email as string };
}

// ---------- Refresh Tokens ----------

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function generateRefreshToken(userId: string): { token: string; record: Omit<RefreshToken, 'revoked_at'> } {
  const token = randomBytes(64).toString('hex');
  const id = randomUUID();
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_EXPIRY_DAYS * 24 * 60 * 60 * 1000).toISOString();

  return {
    token,
    record: {
      id,
      user_id: userId,
      token_hash: hashToken(token),
      expires_at: expiresAt,
      created_at: now,
    },
  };
}

export function saveRefreshToken(record: Omit<RefreshToken, 'revoked_at'>): void {
  const db = getDb();
  db.prepare(
    'INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
  ).run(record.id, record.user_id, record.token_hash, record.expires_at, record.created_at);
}

export function validateRefreshToken(token: string): RefreshToken | null {
  const db = getDb();
  const tokenHash = hashToken(token);
  const row = db.prepare(
    'SELECT * FROM refresh_tokens WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ?',
  ).get(tokenHash, new Date().toISOString()) as RefreshToken | undefined;
  return row ?? null;
}

export function revokeRefreshToken(id: string): void {
  const db = getDb();
  db.prepare(
    'UPDATE refresh_tokens SET revoked_at = ? WHERE id = ?',
  ).run(new Date().toISOString(), id);
}

export function revokeAllUserRefreshTokens(userId: string): void {
  const db = getDb();
  db.prepare(
    'UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
  ).run(new Date().toISOString(), userId);
}

/**
 * Remove expired tokens and tokens revoked more than 7 days ago.
 * Returns the number of deleted rows.
 */
export function cleanupExpiredTokens(): number {
  const db = getDb();
  const now = new Date().toISOString();
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const result = db.prepare(
    'DELETE FROM refresh_tokens WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)',
  ).run(now, sevenDaysAgo);

  return result.changes;
}

// ---------- User CRUD ----------

export function createUser(email: string, passwordHash: string, displayName?: string): User {
  const db = getDb();
  const id = randomUUID();
  const now = new Date().toISOString();

  db.prepare(
    'INSERT INTO users (id, email, password_hash, display_name, created_at) VALUES (?, ?, ?, ?, ?)',
  ).run(id, email, passwordHash, displayName ?? null, now);

  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as User;
}

export function getUserByEmail(email: string): User | undefined {
  const db = getDb();
  return db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE').get(email) as User | undefined;
}

export function getUserById(id: string): User | undefined {
  const db = getDb();
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as User | undefined;
}

// ---------- Default Group ----------

export function createDefaultGroup(userId: string): void {
  const db = getDb();
  const id = randomUUID();
  const now = new Date().toISOString();

  db.prepare(
    'INSERT INTO groups (id, user_id, name, color, "order", is_default, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(id, userId, 'Ungrouped', null, 0, 1, now);
}
