import { and, eq } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { isGlobalAdmin, type ProjectRole } from '@lagos/shared';
import type { DatabaseClient } from '../db/client.js';
import { withProjectContext } from '../db/rls.js';
import { projectConfigs, projectMemberships, projects } from '../db/schema.js';

export interface ProjectAccessContext {
  project: typeof projects.$inferSelect;
  projectRole: ProjectRole | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    projectAccess?: ProjectAccessContext;
  }
}

export function buildRequireProjectAccess(db: DatabaseClient) {
  return async function requireProjectAccess(request: FastifyRequest, reply: FastifyReply) {
    const user = request.authUser;
    if (!user) {
      return reply.status(401).send({ code: 'UNAUTHENTICATED', message: 'Não autenticado.' });
    }

    const params = request.params as { projectId?: string };
    const projectId = params.projectId;
    if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId)) {
      return reply.status(400).send({ code: 'INVALID_PROJECT_ID', message: 'ID de projeto inválido.' });
    }

    const [project] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);

    if (!project) {
      return reply.status(404).send({ code: 'PROJECT_NOT_FOUND', message: 'Projeto não encontrado.' });
    }

    const [membership] = await db
      .select()
      .from(projectMemberships)
      .where(
        and(
          eq(projectMemberships.projectId, projectId),
          eq(projectMemberships.userId, user.userId),
        ),
      )
      .limit(1);

    const role = (membership?.role as ProjectRole | undefined) ?? null;

    if (!isGlobalAdmin(user) && role === null) {
      return reply.status(403).send({
        code: 'PROJECT_ACCESS_DENIED',
        message: 'Acesso negado: usuário não possui permissão neste projeto (RNF-01).',
      });
    }

    if (!isGlobalAdmin(user) && role === 'CLIENTE_VIEW') {
      const [cfg] = await withProjectContext(db, projectId, (tx) =>
        tx.select().from(projectConfigs).where(eq(projectConfigs.projectId, projectId)).limit(1),
      );
      if (!cfg?.clientDirectLoginEnabled) {
        return reply.status(403).send({
          code: 'CLIENT_DIRECT_LOGIN_DISABLED',
          message: 'Acesso direto do cliente desativado neste projeto (entrega externa via Drive).',
        });
      }
    }

    request.projectAccess = {
      project,
      projectRole: isGlobalAdmin(user) && role === null ? 'PROJECT_ADMIN' : role,
    };
  };
}
