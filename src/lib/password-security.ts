import crypto from 'node:crypto';

const SCRYPT_KEYLEN = 64;

/**
 * Hashes a plain-text password using Node's native scrypt KDF with a unique 16-byte random salt.
 */
export function hashPassword(plainPassword: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(plainPassword, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${derivedKey}`;
}

/**
 * Verifies a plain-text password against a stored scrypt hash using constant-time comparison.
 */
export function verifyPassword(plainPassword: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt$')) {
    return false;
  }
  const parts = storedHash.split('$');
  if (parts.length !== 3) {
    return false;
  }
  const [, salt, originalHex] = parts;
  if (!salt || !originalHex) {
    return false;
  }

  const candidateBuf = crypto.scryptSync(plainPassword, salt, SCRYPT_KEYLEN);
  const originalBuf = Buffer.from(originalHex, 'hex');

  if (candidateBuf.length !== originalBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(candidateBuf, originalBuf);
}

/**
 * Generates a cryptographically strong 256-bit opaque session token and its SHA-256 hash.
 */
export function generateSessionToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  return { rawToken, tokenHash };
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}
