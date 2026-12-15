/**
 * Rotas de autenticação e gestão de sessão da API.
 *
 * Endpoints cobertos:
 * - POST `/api/auth/login`: autenticação por e-mail/senha com emissão de JWT e cookie HTTP-only.
 * - POST `/api/auth/logout`: encerramento de sessão com limpeza do cookie de autenticação.
 * - GET `/api/auth/me`: retorno do contexto do usuário autenticado na sessão atual.
 */
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { LoginSchema, type GlobalRole } from '@lagos/shared';
import type { DatabaseClient } from '../db/client.js';
import { users } from '../db/schema.js';
import { signSessionToken, verifyPassword } from '../lib/crypto.js';
import { buildRequireAuth, SESSION_COOKIE_NAME } from '../middleware/auth.js';

/**
 * Registra as rotas de autenticação (`login`, `logout` e consulta de sessão `me`) no Fastify.
 */
export function registerAuthRoutes(
  app: FastifyInstance,
  db: DatabaseClient,
  jwtSecret: string,
) {
  const requireAuth = buildRequireAuth(jwtSecret);

  // Autenticação de usuário com emissão de token JWT e gravação em cookie HTTP-only (12h)
  app.post('/api/auth/login', async (request, reply) => {
    const parsed = LoginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        code: 'VALIDATION_ERROR',
        message: 'E-mail e senha são obrigatórios.',
        issues: parsed.error.issues,
      });
    }

    const email = parsed.data.email.toLowerCase().trim();
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);

    // Bloqueia usuário inexistente, inativo ou com senha inválida
    if (!user || !user.isActive || !verifyPassword(parsed.data.password, user.passwordHash)) {
      return reply.status(401).send({
        code: 'INVALID_CREDENTIALS',
        message: 'Credenciais inválidas.',
      });
    }

    const token = await signSessionToken(
      {
        sub: user.id,
        email: user.email,
        name: user.name,
        globalRole: user.globalRole as GlobalRole,
      },
      jwtSecret,
    );

    reply.setCookie(SESSION_COOKIE_NAME, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 60 * 60 * 12,
    });

    return reply.send({
      token,
      user: {
        userId: user.id,
        name: user.name,
        email: user.email,
        globalRole: user.globalRole,
      },
    });
  });

  // Encerramento da sessão removendo o cookie HTTP-only
  app.post('/api/auth/logout', async (_request, reply) => {
    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return reply.send({ ok: true });
  });

  // Consulta os dados do usuário autenticado via middleware requireAuth
  app.get('/api/auth/me', { preHandler: requireAuth }, async (request, reply) => {
    return reply.send({ user: request.authUser });
  });
}
