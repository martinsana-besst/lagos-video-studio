/**
 * Utilitários criptográficos do backend da plataforma Lagos.
 * Provê hashing seguro de senhas com `scrypt`, emissão e validação de tokens JWT de sessão (HS256)
 * e assinatura/verificação HMAC-SHA256 de URLs temporárias para objetos de armazenamento.
 */
import { randomBytes, scryptSync, timingSafeEqual, createHmac } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import type { GlobalRole } from '@lagos/shared';

/**
 * Gera um hash seguro de senha usando salt aleatório de 16 bytes e algoritmo `scrypt`.
 */
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

/**
 * Verifica uma senha em texto plano contra o hash armazenado no formato `salt:hash`
 * usando comparação em tempo constante (`timingSafeEqual`).
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, hashHex] = storedHash.split(':');
  if (!salt || !hashHex) return false;
  const derived = scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(hashHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return timingSafeEqual(derived, storedBuf);
}

/**
 * Payload armazenado nos tokens JWT de sessão autenticada da plataforma Lagos.
 */
export interface SessionJwtPayload {
  sub: string;
  email: string;
  name: string;
  globalRole: GlobalRole;
}

/**
 * Assina um token JWT HS256 de sessão com validade de 12 horas para o usuário autenticado.
 */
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

/**
 * Valida e decodifica um token JWT de sessão, retornando `null` se expirado ou inválido.
 */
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

/**
 * Gera uma assinatura HMAC-SHA256 para autenticar o acesso temporário a uma chave de storage local.
 */
export function signStorageKey(
  key: string,
  expiresAtMs: number,
  secret: string,
): string {
  return createHmac('sha256', secret).update(`${key}:${expiresAtMs}`).digest('hex');
}

/**
 * Valida a expiração e a assinatura HMAC-SHA256 de uma URL assinada de storage local.
 */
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
