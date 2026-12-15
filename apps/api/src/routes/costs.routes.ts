/**
 * Rotas de apuração e consulta de custos operacionais por projeto e visão global (RF-O04 / RNF-07).
 *
 * Regras de negócio e segurança:
 * - `GET /api/projects/:projectId/costs`: acessível a membros autorizados do projeto (`requireProjectAccess`),
 *   consolidando custos de IA (LLM), TTS (ElevenLabs), avatar (HeyGen) e renderização.
 * - `GET /api/costs/overview`: consolidado financeiro multi-projeto restrito exclusivamente a administradores globais (`isGlobalAdmin`).
 */
import type { FastifyInstance } from 'fastify';
import { isGlobalAdmin } from '@lagos/shared';
import type { DatabaseClient } from '../db/client.js';
import { projects } from '../db/schema.js';
import { buildRequireAuth } from '../middleware/auth.js';
import { buildRequireProjectAccess } from '../middleware/project-access.js';
import { getProjectCostSummary } from '../services/cost-tracker.service.js';

/**
 * Registra as rotas de consulta de custos por projeto e o consolidado financeiro global.
 */
export function registerCostRoutes(
  app: FastifyInstance,
  db: DatabaseClient,
  jwtSecret: string,
) {
  const requireAuth = buildRequireAuth(jwtSecret);
  const requireProjectAccess = buildRequireProjectAccess(db);

  // RF-O04 / RNF-07: Painel de custos por projeto (IA, ElevenLabs, HeyGen, Renderização), com filtro opcional por productionId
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

  // Visão consolidada Admin Lagos de todos os projetos (restrita a administradores globais)
  app.get('/api/costs/overview', { preHandler: requireAuth }, async (request, reply) => {
    // Validação de perfil: bloqueia usuários sem perfil global administrativo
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
