import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AuthUserContext } from '@lagos/shared';
import { verifySessionToken } from '../lib/crypto.js';

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthUserContext;
  }
}

export const SESSION_COOKIE_NAME = 'lagos_session';

export function buildRequireAuth(jwtSecret: string) {
  return async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
    const cookieToken = request.cookies?.[SESSION_COOKIE_NAME];
    const authHeader = request.headers.authorization;
    const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
    const queryToken = (request.query as { token?: string } | undefined)?.token;
    const token = bearerToken || cookieToken || queryToken;

    if (!token) {
      return reply.status(401).send({
        code: 'UNAUTHENTICATED',
        message: 'Autenticação obrigatória para acessar a plataforma.',
      });
    }

    const verified = await verifySessionToken(token, jwtSecret);
    if (!verified) {
      return reply.status(401).send({
        code: 'INVALID_SESSION',
        message: 'Sessão expirada ou inválida. Faça login novamente.',
      });
    }

    request.authUser = {
      userId: verified.sub,
      email: verified.email,
      name: verified.name,
      globalRole: verified.globalRole,
    };
  };
}
