/**
 * Middleware de autenticação JWT para rotas protegidas do backend da plataforma Lagos.
 * Extrai o token de sessão do cabeçalho Authorization Bearer, cookie HTTP ou query string,
 * valida sua assinatura e popula `request.authUser` no ciclo da requisição Fastify.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AuthUserContext } from '@lagos/shared';
import { verifySessionToken } from '../lib/crypto.js';

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthUserContext;
  }
}

/**
 * Nome do cookie HTTP que armazena o token JWT de sessão na plataforma.
 */
export const SESSION_COOKIE_NAME = 'lagos_session';

/**
 * Constrói o hook Fastify responsável por exigir sessão autenticada válida nas rotas protegidas.
 */
export function buildRequireAuth(jwtSecret: string) {
  return async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
    // Aceita token via header Bearer, cookie de sessão ou parâmetro de query (ex.: streams/downloads)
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

    // Valida assinatura e expiração do JWT de sessão
    const verified = await verifySessionToken(token, jwtSecret);
    if (!verified) {
      return reply.status(401).send({
        code: 'INVALID_SESSION',
        message: 'Sessão expirada ou inválida. Faça login novamente.',
      });
    }

    // Anexa o contexto do usuário autenticado à requisição para uso dos middlewares e handlers
    request.authUser = {
      userId: verified.sub,
      email: verified.email,
      name: verified.name,
      globalRole: verified.globalRole,
    };
  };
}
