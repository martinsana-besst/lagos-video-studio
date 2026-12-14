import { randomBytes, scryptSync, timingSafeEqual, createHmac } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import type { GlobalRole } from '@lagos/shared';

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, hashHex] = storedHash.split(':');
  if (!salt || !hashHex) return false;
  const derived = scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(hashHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return timingSafeEqual(derived, storedBuf);
}

export interface SessionJwtPayload {
  sub: string;
  email: string;
  name: string;
  globalRole: GlobalRole;
}

export async function signSessionToken(
  payload: SessionJwtPayload,
  secret: string,
): Promise<string> {
  const key = new TextEncoder().encode(secret);
  return new SignJWT({
    email: payload.email,
    name: payload.name,
    globalRole: payload.globalRole,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime('12h')
    .sign(key);
}

export async function verifySessionToken(
  token: string,
  secret: string,
): Promise<SessionJwtPayload | null> {
  try {
    const key = new TextEncoder().encode(secret);
    const { payload } = await jwtVerify(token, key);
    if (!payload.sub || typeof payload.email !== 'string' || typeof payload.name !== 'string') {
      return null;
    }
    return {
      sub: payload.sub,
      email: payload.email,
      name: payload.name,
      globalRole: (payload.globalRole as GlobalRole) || 'USER',
    };
  } catch {
    return null;
  }
}

export function signStorageKey(
  key: string,
  expiresAtMs: number,
  secret: string,
): string {
  return createHmac('sha256', secret).update(`${key}:${expiresAtMs}`).digest('hex');
}

export function verifyStorageSignature(
  key: string,
  expiresAtMs: number,
  sig: string,
  secret: string,
): boolean {
  if (Date.now() > expiresAtMs) return false;
  const expected = signStorageKey(key, expiresAtMs, secret);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(sig, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
