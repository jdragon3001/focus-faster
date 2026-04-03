import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { initDatabase, closeDatabase, getDb } from '../../src/db/connection.js';
import {
  hashPassword,
  verifyPassword,
  generateAccessToken,
  verifyAccessToken,
  generateRefreshToken,
  saveRefreshToken,
  validateRefreshToken,
  revokeRefreshToken,
  revokeAllUserRefreshTokens,
  cleanupExpiredTokens,
  createUser,
  getUserByEmail,
  getUserById,
  createDefaultGroup,
} from '../../src/services/auth.js';

const TEST_SECRET = 'placeholder-test-value-not-a-real-secret-0000';

beforeEach(() => {
  // Fresh in-memory database for every test — fully isolated
  initDatabase(':memory:');
});

afterEach(() => {
  closeDatabase();
});

// ---------------------------------------------------------------------------
// Password hashing
// ---------------------------------------------------------------------------

describe('hashPassword / verifyPassword', () => {
  it('hashes a password and verifies the correct password', async () => {
    const hash = await hashPassword('correct-horse-battery-staple');
    expect(await verifyPassword('correct-horse-battery-staple', hash)).toBe(true);
  });

  it('rejects the wrong password', async () => {
    const hash = await hashPassword('correct-horse');
    expect(await verifyPassword('wrong-horse', hash)).toBe(false);
  });

  it('produces a different hash each call (bcrypt salt)', async () => {
    const h1 = await hashPassword('same-password');
    const h2 = await hashPassword('same-password');
    expect(h1).not.toBe(h2);
  });

  it('returns a non-empty string that starts with $2b$ (bcrypt marker)', async () => {
    const hash = await hashPassword('test');
    expect(hash.startsWith('$2b$') || hash.startsWith('$2a$')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// JWT access tokens
// ---------------------------------------------------------------------------

describe('generateAccessToken / verifyAccessToken', () => {
  it('issues a token that verifies successfully', async () => {
    const token = await generateAccessToken('user-id-1', 'alice@example.com', TEST_SECRET);
    const payload = await verifyAccessToken(token, TEST_SECRET);
    expect(payload.sub).toBe('user-id-1');
    expect(payload.email).toBe('alice@example.com');
  });

  it('rejects a token signed with a different secret', async () => {
    const token = await generateAccessToken('user-id-1', 'alice@example.com', TEST_SECRET);
    await expect(verifyAccessToken(token, 'wrong-secret')).rejects.toThrow();
  });

  it('rejects a tampered token', async () => {
    const token = await generateAccessToken('user-id-1', 'alice@example.com', TEST_SECRET);
    const tampered = token.slice(0, -4) + 'XXXX';
    await expect(verifyAccessToken(tampered, TEST_SECRET)).rejects.toThrow();
  });

  it('produces a JWT string with three dot-separated segments', async () => {
    const token = await generateAccessToken('user-id-1', 'alice@example.com', TEST_SECRET);
    expect(token.split('.').length).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Refresh token lifecycle
// ---------------------------------------------------------------------------

describe('generateRefreshToken', () => {
  it('produces a 128-character hex token', () => {
    const user = createUser('bob@example.com', 'hash');
    const { token } = generateRefreshToken(user.id);
    expect(token).toMatch(/^[0-9a-f]{128}$/);
  });

  it('generates unique tokens on successive calls', () => {
    const user = createUser('carol@example.com', 'hash');
    const { token: t1 } = generateRefreshToken(user.id);
    const { token: t2 } = generateRefreshToken(user.id);
    expect(t1).not.toBe(t2);
  });

  it('record has the correct user_id', () => {
    const user = createUser('dan@example.com', 'hash');
    const { record } = generateRefreshToken(user.id);
    expect(record.user_id).toBe(user.id);
  });

  it('record has an expires_at in the future', () => {
    const user = createUser('eve@example.com', 'hash');
    const { record } = generateRefreshToken(user.id);
    expect(new Date(record.expires_at).getTime()).toBeGreaterThan(Date.now());
  });
});

describe('saveRefreshToken / validateRefreshToken', () => {
  it('validates a saved token', () => {
    const user = createUser('frank@example.com', 'hash');
    const { token, record } = generateRefreshToken(user.id);
    saveRefreshToken(record);
    const found = validateRefreshToken(token);
    expect(found).not.toBeNull();
    expect(found!.id).toBe(record.id);
    expect(found!.user_id).toBe(user.id);
  });

  it('returns null for an unknown token', () => {
    const user = createUser('grace@example.com', 'hash');
    generateRefreshToken(user.id); // generate but do NOT save
    expect(validateRefreshToken('deadbeef')).toBeNull();
  });

  it('returns null after the token has been revoked', () => {
    const user = createUser('henry@example.com', 'hash');
    const { token, record } = generateRefreshToken(user.id);
    saveRefreshToken(record);
    revokeRefreshToken(record.id);
    expect(validateRefreshToken(token)).toBeNull();
  });
});

describe('revokeRefreshToken', () => {
  it('marks the token as revoked (sets revoked_at)', () => {
    const user = createUser('iris@example.com', 'hash');
    const { token, record } = generateRefreshToken(user.id);
    saveRefreshToken(record);

    revokeRefreshToken(record.id);

    // After revocation, validation should return null
    expect(validateRefreshToken(token)).toBeNull();
  });

  it('is idempotent — revoking twice does not throw', () => {
    const user = createUser('jack@example.com', 'hash');
    const { record } = generateRefreshToken(user.id);
    saveRefreshToken(record);

    expect(() => {
      revokeRefreshToken(record.id);
      revokeRefreshToken(record.id);
    }).not.toThrow();
  });
});

describe('revokeAllUserRefreshTokens', () => {
  it('revokes every active token for the given user', () => {
    const user = createUser('kate@example.com', 'hash');

    const tokens: string[] = [];
    for (let i = 0; i < 3; i++) {
      const { token, record } = generateRefreshToken(user.id);
      saveRefreshToken(record);
      tokens.push(token);
    }

    // All should be valid before revocation
    for (const t of tokens) {
      expect(validateRefreshToken(t)).not.toBeNull();
    }

    revokeAllUserRefreshTokens(user.id);

    // All should be invalid after
    for (const t of tokens) {
      expect(validateRefreshToken(t)).toBeNull();
    }
  });

  it('does not affect tokens belonging to a different user', () => {
    const userA = createUser('leo@example.com', 'hash');
    const userB = createUser('mia@example.com', 'hash');

    const { token: tokenA, record: recordA } = generateRefreshToken(userA.id);
    saveRefreshToken(recordA);
    const { token: tokenB, record: recordB } = generateRefreshToken(userB.id);
    saveRefreshToken(recordB);

    revokeAllUserRefreshTokens(userA.id);

    expect(validateRefreshToken(tokenA)).toBeNull();
    expect(validateRefreshToken(tokenB)).not.toBeNull(); // userB unaffected
  });
});

describe('cleanupExpiredTokens', () => {
  it('removes tokens where expires_at is in the past', () => {
    const user = createUser('noah@example.com', 'hash');
    const { record } = generateRefreshToken(user.id);

    // Manually insert an already-expired token
    const expiredRecord = {
      ...record,
      expires_at: new Date(Date.now() - 1000).toISOString(), // 1 second ago
    };
    saveRefreshToken(expiredRecord);

    const deleted = cleanupExpiredTokens();
    expect(deleted).toBeGreaterThanOrEqual(1);
  });

  it('does not remove tokens that are still valid', () => {
    const user = createUser('olivia@example.com', 'hash');
    const { token, record } = generateRefreshToken(user.id);
    saveRefreshToken(record);

    cleanupExpiredTokens();

    // Token should still be valid
    expect(validateRefreshToken(token)).not.toBeNull();
  });

  it('removes tokens revoked more than 7 days ago', () => {
    const user = createUser('peter@example.com', 'hash');
    const { record } = generateRefreshToken(user.id);
    saveRefreshToken(record);

    // Manually set revoked_at to 8 days ago via the DB
    const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
    getDb()
      .prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE id = ?')
      .run(eightDaysAgo, record.id);

    const deleted = cleanupExpiredTokens();
    expect(deleted).toBeGreaterThanOrEqual(1);
  });

  it('returns 0 when there is nothing to clean up', () => {
    // Empty database — nothing to delete
    const deleted = cleanupExpiredTokens();
    expect(deleted).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// User CRUD
// ---------------------------------------------------------------------------

describe('createUser', () => {
  it('creates a user and returns the full record', () => {
    const user = createUser('quinn@example.com', 'hashed-pw');
    expect(user.email).toBe('quinn@example.com');
    expect(user.password_hash).toBe('hashed-pw');
    expect(typeof user.id).toBe('string');
    expect(user.id.length).toBeGreaterThan(0);
    expect(typeof user.created_at).toBe('string');
  });

  it('stores display_name when provided', () => {
    const user = createUser('rose@example.com', 'hash', 'Rose Smith');
    expect(user.display_name).toBe('Rose Smith');
  });

  it('sets display_name to null when omitted', () => {
    const user = createUser('sam@example.com', 'hash');
    expect(user.display_name).toBeNull();
  });

  it('throws on duplicate email', () => {
    createUser('tina@example.com', 'hash');
    expect(() => createUser('tina@example.com', 'other-hash')).toThrow();
  });
});

describe('getUserByEmail', () => {
  it('retrieves a user by exact email', () => {
    const created = createUser('uma@example.com', 'hash');
    const found = getUserByEmail('uma@example.com');
    expect(found).not.toBeUndefined();
    expect(found!.id).toBe(created.id);
  });

  it('is case-insensitive (COLLATE NOCASE)', () => {
    createUser('Victor@example.com', 'hash');
    const found = getUserByEmail('victor@example.com');
    expect(found).not.toBeUndefined();
  });

  it('returns undefined for an unknown email', () => {
    expect(getUserByEmail('nobody@example.com')).toBeUndefined();
  });
});

describe('getUserById', () => {
  it('retrieves a user by id', () => {
    const created = createUser('wendy@example.com', 'hash');
    const found = getUserById(created.id);
    expect(found).not.toBeUndefined();
    expect(found!.email).toBe('wendy@example.com');
  });

  it('returns undefined for an unknown id', () => {
    expect(getUserById('00000000-0000-0000-0000-000000000000')).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Default group
// ---------------------------------------------------------------------------

describe('createDefaultGroup', () => {
  it('creates a group with is_default=1 for the user', () => {
    const user = createUser('xena@example.com', 'hash');
    createDefaultGroup(user.id);

    const group = getDb()
      .prepare('SELECT * FROM groups WHERE user_id = ?')
      .get(user.id) as { name: string; is_default: number; user_id: string } | undefined;

    expect(group).not.toBeUndefined();
    expect(group!.name).toBe('Default');
    expect(group!.is_default).toBe(1);
    expect(group!.user_id).toBe(user.id);
  });

  it('does not throw when called once', () => {
    const user = createUser('yuki@example.com', 'hash');
    expect(() => createDefaultGroup(user.id)).not.toThrow();
  });
});
