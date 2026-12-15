/**
 * Rotas de conectores de dados externos, agendamentos periódicos e produção em lote por projeto.
 *
 * Regras de negócio e segurança:
 * - Todos os endpoints exigem autenticação (`requireAuth`) e acesso ao projeto (`requireProjectAccess`).
 * - Isolamento multi-tenant garantido via RLS (`withProjectContext`).
 * - Conectores armazenam apenas referência à variável de ambiente de autenticação (`authEnvVar`), sem segredos no banco (RF-D02/RF-D03).
 * - Criação de conectores e agendamentos restrita a Administrador do Projeto ou Admin Lagos (`canConfigureProject`).
 * - Sincronização, disparo manual de agendamentos e criação de lotes exigem permissão de edição (`canEditProduction`).
 */
import { desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  BatchCreateSchema,
  canConfigureProject,
  canEditProduction,
  DataConnectorCreateSchema,
  ScheduleCreateSchema,
} from '@lagos/shared';
import type { DatabaseClient } from '../db/client.js';
import { withProjectContext } from '../db/rls.js';
import {
  productionBatches,
  productionSchedules,
  projectDataConnectors,
} from '../db/schema.js';
import { buildRequireAuth } from '../middleware/auth.js';
import { buildRequireProjectAccess } from '../middleware/project-access.js';
import {
  syncProjectConnector,
  type ConnectorHttpFetcher,
} from '../services/data-connector.service.js';
import { recordHistory } from '../services/history.service.js';
import {
  createAndProcessBatch,
  triggerScheduleExecution,
} from '../services/scheduler-batch.service.js';

/**
 * Registra as rotas de conectores de API, agendamentos recorrentes e lotes de produção do projeto.
 */
export function registerConnectorScheduleRoutes(
  app: FastifyInstance,
  db: DatabaseClient,
  jwtSecret: string,
  deps?: { connectorFetcher?: ConnectorHttpFetcher },
) {
  const requireAuth = buildRequireAuth(jwtSecret);
  const requireProjectAccess = buildRequireProjectAccess(db);

  // RF-D02 / RF-D03: Lista conectores de API configurados no projeto (isolamento RLS, sem segredos no banco)
  app.get(
    '/api/projects/:projectId/connectors',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const { project } = request.projectAccess!;
      const rows = await withProjectContext(db, project.id, (tx) =>
        tx.select().from(projectDataConnectors).orderBy(desc(projectDataConnectors.createdAt)),
      );
      return reply.send({ connectors: rows });
    },
  );

  // RF-D02 / RF-D03: Cadastra conector de API externo (restrito a Administrador do Projeto ou Admin Lagos)
  app.post(
    '/api/projects/:projectId/connectors',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      // Validação de permissão por perfil: apenas quem configura o projeto pode cadastrar conectores
      if (!canConfigureProject(user, projectRole)) {
        return reply.status(403).send({
          code: 'FORBIDDEN_CONNECTOR_CREATE',
          message: 'Apenas Administrador do Projeto ou Admin Lagos podem configurar conectores.',
        });
      }

      const parsed = DataConnectorCreateSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }

      const created = await withProjectContext(db, project.id, async (tx) => {
        const [conn] = await tx
          .insert(projectDataConnectors)
          .values({
            projectId: project.id,
            name: parsed.data.name.trim(),
            connectorType: parsed.data.connectorType,
            endpointUrl: parsed.data.endpointUrl,
            authType: parsed.data.authType,
            authEnvVar: parsed.data.authEnvVar ?? null,
            headersJson: parsed.data.headersConfig,
            autoImportEnabled: parsed.data.autoImportEnabled,
            cronExpression: parsed.data.cronExpression ?? null,
            createdBy: user.userId,
          })
          .returning();

        await recordHistory(tx, {
          projectId: project.id,
          actionType: 'CONNECTOR_CREATED',
          summary: `Conector de dados "${conn.name}" (${conn.connectorType}) configurado`,
          details: { connectorId: conn.id, authEnvVar: conn.authEnvVar },
          actor: user,
          actorProjectRole: projectRole,
        });

        return conn;
      });

      return reply.status(201).send({ connector: created });
    },
  );

  // Sincroniza dados de um conector externo para o projeto ou produção específica
  app.post(
    '/api/projects/:projectId/connectors/:connectorId/sync',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { connectorId } = request.params as { connectorId: string };
      const body = (request.body || {}) as { productionId?: string };

      // Validação de permissão: exige perfil com capacidade de edição na produção
      if (!canEditProduction(user, projectRole)) {
        return reply.status(403).send({
          code: 'FORBIDDEN_CONNECTOR_SYNC',
          message: 'Sem permissão para sincronizar bases neste projeto.',
        });
      }

      try {
        const result = await syncProjectConnector({
          db,
          projectId: project.id,
          connectorId,
          productionId: body.productionId,
          actor: user,
          actorRole: projectRole,
          fetcher: deps?.connectorFetcher,
        });
        return reply.status(201).send(result);
      } catch (err) {
        return reply.status(422).send({
          code: 'CONNECTOR_SYNC_FAILED',
          message: err instanceof Error ? err.message : 'Falha ao sincronizar conector',
        });
      }
    },
  );

  // Lista agendamentos por periodicidade do projeto (com isolamento RLS)
  app.get(
    '/api/projects/:projectId/schedules',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const { project } = request.projectAccess!;
      const rows = await withProjectContext(db, project.id, (tx) =>
        tx.select().from(productionSchedules).orderBy(desc(productionSchedules.createdAt)),
      );
      return reply.send({ schedules: rows });
    },
  );

  // Cria um agendamento periódico de produção (restrito a Administrador do Projeto ou Admin Lagos)
  app.post(
    '/api/projects/:projectId/schedules',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      // Validação de permissão por perfil: criação de agendamentos exige configuração de projeto
      if (!canConfigureProject(user, projectRole)) {
        return reply.status(403).send({
          code: 'FORBIDDEN_SCHEDULE_CREATE',
          message: 'Apenas Administrador do Projeto ou Admin Lagos podem criar agendamentos.',
        });
      }

      const parsed = ScheduleCreateSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }

      const created = await withProjectContext(db, project.id, async (tx) => {
        const [schedule] = await tx
          .insert(productionSchedules)
          .values({
            projectId: project.id,
            name: parsed.data.name.trim(),
            periodicity: parsed.data.periodicity,
            outputFormat: parsed.data.outputFormat,
            visualStyle: parsed.data.visualStyle,
            cronExpression: parsed.data.cronExpression,
            connectorId: parsed.data.connectorId ?? null,
            status: parsed.data.status,
            nextRunAt: new Date(Date.now() + 24 * 3600 * 1000),
            createdBy: user.userId,
          })
          .returning();
        return schedule;
      });

      return reply.status(201).send({ schedule: created });
    },
  );

  // Dispara manualmente a execução de um agendamento existente
  app.post(
    '/api/projects/:projectId/schedules/:scheduleId/trigger',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { scheduleId } = request.params as { scheduleId: string };
      // Validação de permissão: apenas perfis editores podem disparar execução
      if (!canEditProduction(user, projectRole)) {
        return reply.status(403).send({
          code: 'FORBIDDEN_SCHEDULE_TRIGGER',
          message: 'Sem permissão para disparar agendamento.',
        });
      }

      const result = await triggerScheduleExecution({
        db,
        projectId: project.id,
        scheduleId,
        actor: user,
        actorRole: projectRole,
      });
      return reply.status(201).send(result);
    },
  );

  // Lista lotes de produção em massa do projeto (isolamento RLS)
  app.get(
    '/api/projects/:projectId/batches',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const { project } = request.projectAccess!;
      const rows = await withProjectContext(db, project.id, (tx) =>
        tx.select().from(productionBatches).orderBy(desc(productionBatches.createdAt)),
      );
      return reply.send({ batches: rows });
    },
  );

  // Cria e inicia o processamento de uma produção em lote (exige permissão de edição)
  app.post(
    '/api/projects/:projectId/batches',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      // Validação de permissão: perfil somente leitura não pode criar lotes
      if (!canEditProduction(user, projectRole)) {
        return reply.status(403).send({
          code: 'FORBIDDEN_BATCH_CREATE',
          message: 'Sem permissão para criar produção em lote.',
        });
      }

      const parsed = BatchCreateSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }

      const batch = await createAndProcessBatch({
        db,
        projectId: project.id,
        name: parsed.data.name.trim(),
        items: parsed.data.items,
        actor: user,
        actorRole: projectRole,
      });
      return reply.status(201).send({ batch });
    },
  );
}
