import crypto from 'node:crypto';

export const LOCAL_TOKEN_PREFIX = 'local_';
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

const SCRYPT_KEYLEN = 64;
const SCRYPT_OPTS = { N: 16384, r: 8, p: 1 };

export function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9._-]/g, '');
}

export function isValidUsername(username: string): boolean {
  return /^[a-z0-9._-]{3,40}$/.test(username);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN, SCRYPT_OPTS).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexKey] = parts;
  if (!salt || !hexKey) return false;
  try {
    const keyBuf = Buffer.from(hexKey, 'hex');
    const derived = crypto.scryptSync(password, salt, keyBuf.length, SCRYPT_OPTS);
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}

export function createSessionToken(): { rawToken: string; tokenHash: string; expiresAt: Date } {
  const secret = crypto.randomBytes(32).toString('base64url');
  const rawToken = `${LOCAL_TOKEN_PREFIX}${secret}`;
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  return { rawToken, tokenHash, expiresAt };
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function makeOpdUsername(kodeOpd: string): string {
  const clean = kodeOpd
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const base = clean ? `opd_${clean}` : 'opd_umum';
  return base.slice(0, 40);
}

// Precomputed dummy hash for constant-time failure when username does not exist
const DUMMY_SALT = crypto.randomBytes(16).toString('hex');
export const DUMMY_PASSWORD_HASH = `${DUMMY_SALT}:${crypto.scryptSync(crypto.randomBytes(16).toString('hex'), DUMMY_SALT, SCRYPT_KEYLEN, SCRYPT_OPTS).toString('hex')}`;
