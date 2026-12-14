import type { FastifyInstance } from 'fastify';
import { isGlobalAdmin } from '@lagos/shared';
import type { DatabaseClient } from '../db/client.js';
import { projects } from '../db/schema.js';
import { buildRequireAuth } from '../middleware/auth.js';
import { buildRequireProjectAccess } from '../middleware/project-access.js';
import { getProjectCostSummary } from '../services/cost-tracker.service.js';

export function registerCostRoutes(
  app: FastifyInstance,
  db: DatabaseClient,
  jwtSecret: string,
) {
  const requireAuth = buildRequireAuth(jwtSecret);
  const requireProjectAccess = buildRequireProjectAccess(db);

  // RF-O04 / RNF-07: Painel de custos por projeto (IA, ElevenLabs, HeyGen, Renderização)
  app.get(
    '/api/projects/:projectId/costs',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const { project } = request.projectAccess!;
      const query = (request.query || {}) as { productionId?: string };
      const summary = await getProjectCostSummary({
        db,
        projectId: project.id,
        productionId: query.productionId,
      });
      return reply.send(summary);
    },
  );

  // Visão consolidada Admin Lagos de todos os projetos
  app.get('/api/costs/overview', { preHandler: requireAuth }, async (request, reply) => {
    if (!isGlobalAdmin(request.authUser!)) {
      return reply.status(403).send({
        code: 'FORBIDDEN_COST_OVERVIEW',
        message: 'Apenas Administrador Lagos ou Gestão podem visualizar o consolidado financeiro global.',
      });
    }

    const allProjects = await db.select().from(projects);
    const items = await Promise.all(
      allProjects.map(async (proj) => {
        const summary = await getProjectCostSummary({ db, projectId: proj.id });
        return {
          projectId: proj.id,
          projectName: proj.name,
          slug: proj.slug,
          grandTotalUsd: summary.grandTotalUsd,
          byProvider: summary.byProvider,
        };
      }),
    );

    const grandTotalUsd = Number(
      items.reduce((acc, item) => acc + item.grandTotalUsd, 0).toFixed(6),
    );
    return reply.send({ grandTotalUsd, projects: items });
  });
}
