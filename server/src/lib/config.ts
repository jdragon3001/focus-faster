/**
 * Single source of truth for runtime configuration.
 * Set once at startup, read from anywhere.
 */

let _jwtSecret = '';

export function setJwtSecret(secret: string): void {
  _jwtSecret = secret;
}

export function getJwtSecret(): string {
  if (!_jwtSecret) {
    throw new Error('JWT secret not configured');
  }
  return _jwtSecret;
}
