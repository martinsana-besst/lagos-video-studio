import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { LoginSchema, type GlobalRole } from '@lagos/shared';
import type { DatabaseClient } from '../db/client.js';
import { users } from '../db/schema.js';
import { signSessionToken, verifyPassword } from '../lib/crypto.js';
import { buildRequireAuth, SESSION_COOKIE_NAME } from '../middleware/auth.js';

export function registerAuthRoutes(
  app: FastifyInstance,
  db: DatabaseClient,
  jwtSecret: string,
) {
  const requireAuth = buildRequireAuth(jwtSecret);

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

  app.post('/api/auth/logout', async (_request, reply) => {
    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return reply.send({ ok: true });
  });

  app.get('/api/auth/me', { preHandler: requireAuth }, async (request, reply) => {
    return reply.send({ user: request.authUser });
  });
}
