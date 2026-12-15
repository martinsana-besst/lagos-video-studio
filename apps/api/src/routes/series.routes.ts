/**
 * Rotas de séries modulares de 5 vídeos (1 resumo geral + 4 aprofundamentos temáticos).
 *
 * Regras de negócio e travas obrigatórias:
 * - Geração (`generate-series`) exige validação prévia aprovada na produção base e permissão `canEditProduction` (RF-04 / RF-R03).
 * - Aprovação em lote dos roteiros (`approve-all-scripts`) exige `canApproveScript` (RF-05).
 * - Renderização em lote (`render-all`) exige `canEditProduction`, roteiros aprovados, co-branding duplo (`assertDualBranding`)
 *   e trava de avatar cartoon exclusiva para projetos internos (`assertAvatarAllowedForProject`, RF-07).
 * - Aprovação final em lote (`approve-batch`) exige `canApproveFinalVideo` e todos os 5 jobs com status `COMPLETED` (RF-08).
 * - Isolamento multi-tenant via RLS (`withProjectContext`).
 */
import { randomUUID } from 'node:crypto';
import { asc, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  assertAvatarAllowedForProject,
  assertDualBranding,
  BatchApproveSeriesSchema,
  canApproveFinalVideo,
  canApproveScript,
  canEditProduction,
  GenerateSeriesPackageSchema,
  type Periodicity,
  RenderSeriesPackageSchema,
} from '@lagos/shared';
import type { DatabaseClient } from '../db/client.js';
import { withProjectContext } from '../db/rls.js';
import {
  approvals,
  exportRecords,
  extractedIndicators,
  productionAnalytics,
  productions,
  projectConfigs,
  renderJobs,
  scriptVersions,
  sourceDocuments,
  validationRuns,
} from '../db/schema.js';
import { buildRequireAuth } from '../middleware/auth.js';
import { buildRequireProjectAccess } from '../middleware/project-access.js';
import type { AiProvider, PdfSegment } from '../providers/ai.provider.js';
import { recordProjectCost } from '../services/cost-tracker.service.js';
import { recordHistory } from '../services/history.service.js';
import type { RenderQueueService } from '../services/render-queue.service.js';

/**
 * Registra as rotas de criação, consulta, aprovação de roteiros, renderização e aprovação final em lote de séries modulares.
 */
export function registerSeriesRoutes(
  app: FastifyInstance,
  db: DatabaseClient,
  jwtSecret: string,
  deps: {
    ai: AiProvider;
    renderQueue: RenderQueueService;
  },
) {
  const requireAuth = buildRequireAuth(jwtSecret);
  const requireProjectAccess = buildRequireProjectAccess(db);

  // Listar pacotes modulares de 5 vídeos do projeto
  app.get(
    '/api/projects/:projectId/series',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const { project } = request.projectAccess!;
      const rows = await withProjectContext(db, project.id, (tx) =>
        tx.select().from(productions).orderBy(asc(productions.seriesSlot), desc(productions.createdAt)),
      );

      const groups = new Map<
        string,
        {
          seriesGroupId: string;
          referencePeriod: string;
          periodicity: string;
          createdAt: Date;
          videos: typeof rows;
        }
      >();

      for (const p of rows) {
        if (!p.seriesGroupId) continue;
        const existing = groups.get(p.seriesGroupId);
        if (existing) {
          existing.videos.push(p);
        } else {
          groups.set(p.seriesGroupId, {
            seriesGroupId: p.seriesGroupId,
            referencePeriod: p.referencePeriod,
            periodicity: p.periodicity,
            createdAt: p.createdAt,
            videos: [p],
          });
        }
      }

      return reply.send({ series: Array.from(groups.values()) });
    },
  );

  // Detalhes de um pacote modular de 5 vídeos (roteiros, render jobs, aprovações e exportações)
  app.get(
    '/api/projects/:projectId/series/:seriesGroupId',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const { project } = request.projectAccess!;
      const { seriesGroupId } = request.params as { seriesGroupId: string };

      const detail = await withProjectContext(db, project.id, async (tx) => {
        const [cfg] = await tx
          .select()
          .from(projectConfigs)
          .where(eq(projectConfigs.projectId, project.id))
          .limit(1);

        const items = await tx
          .select()
          .from(productions)
          .where(eq(productions.seriesGroupId, seriesGroupId))
          .orderBy(asc(productions.seriesSlot));

        if (items.length === 0) return null;

        const enriched = await Promise.all(
          items.map(async (prod) => {
            const scripts = await tx
              .select()
              .from(scriptVersions)
              .where(eq(scriptVersions.productionId, prod.id))
              .orderBy(desc(scriptVersions.versionNumber));
            const jobs = await tx
              .select()
              .from(renderJobs)
              .where(eq(renderJobs.productionId, prod.id))
              .orderBy(desc(renderJobs.createdAt));
            const prodApprovals = await tx
              .select()
              .from(approvals)
              .where(eq(approvals.productionId, prod.id))
              .orderBy(desc(approvals.decidedAt));
            const prodExports = await tx
              .select()
              .from(exportRecords)
              .where(eq(exportRecords.productionId, prod.id))
              .orderBy(desc(exportRecords.exportedAt));

            return {
              production: prod,
              currentScript: scripts[0] ?? null,
              latestRenderJob: jobs[0] ?? null,
              approvals: prodApprovals,
              exports: prodExports,
            };
          }),
        );

        return { project, config: cfg, seriesGroupId, videos: enriched };
      });

      if (!detail) {
        return reply.status(404).send({ code: 'SERIES_NOT_FOUND', message: 'Pacote modular de série não encontrado.' });
      }

      return reply.send(detail);
    },
  );

  // RF-04 / RF-R03: Gerar série modular de 5 vídeos (1 resumo geral + 4 aprofundamentos) a partir da mesma base validada
  app.post(
    '/api/projects/:projectId/productions/:productionId/generate-series',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };

      // Validação de permissão para gerar pacote modular de série
      if (!canEditProduction(user, projectRole)) {
        return reply.status(403).send({ code: 'FORBIDDEN_GENERATE_SERIES', message: 'Sem permissão para gerar pacote modular.' });
      }

      const parsed = GenerateSeriesPackageSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }

      const result = await withProjectContext(db, project.id, async (tx) => {
        const [baseProd] = await tx
          .select()
          .from(productions)
          .where(eq(productions.id, productionId))
          .limit(1);
        if (!baseProd) return { error: 'NOT_FOUND' as const };

        const [cfg] = await tx
          .select()
          .from(projectConfigs)
          .where(eq(projectConfigs.projectId, project.id))
          .limit(1);

        const [latestValidation] = await tx
          .select()
          .from(validationRuns)
          .where(eq(validationRuns.productionId, productionId))
          .orderBy(desc(validationRuns.createdAt))
          .limit(1);

        const baseIndicators = await tx
          .select()
          .from(extractedIndicators)
          .where(eq(extractedIndicators.productionId, productionId));

        if (!latestValidation || !latestValidation.overallPassed || baseIndicators.length === 0) {
          return { error: 'VALIDATION_REQUIRED' as const };
        }

        const [analytics] = await tx
          .select()
          .from(productionAnalytics)
          .where(eq(productionAnalytics.productionId, productionId))
          .limit(1);

        const docs = await tx
          .select()
          .from(sourceDocuments)
          .where(eq(sourceDocuments.productionId, productionId));

        const segments: PdfSegment[] = docs.flatMap((d) => d.segmentsJson);

        const generatedSlots = await deps.ai.generateSeriesScripts({
          projectName: project.name,
          clientName: project.clientName,
          referencePeriod: baseProd.referencePeriod,
          periodicity: baseProd.periodicity as Periodicity,
          segments,
          indicators: baseIndicators.map((i) => ({
            id: i.id,
            indicatorKey: i.indicatorKey,
            label: i.label,
            valueText: i.valueText,
            numericValue: i.numericValue,
            unit: i.unit,
            deltaText: i.deltaText,
            category: i.category as 'KPI',
            sourcePage: i.sourcePage,
            sourceExcerpt: i.sourceExcerpt,
            sentimentBase: (i.sentimentBase as 'ALERTS_SENT' | 'TOTAL_MENTIONS' | null) ?? null,
          })),
          analytics: analytics
            ? {
                completeness: analytics.completenessJson,
                comparisons: analytics.comparisonsJson,
                trends: analytics.trendsJson,
              }
            : undefined,
          completenessJustification: parsed.data.justification ?? baseProd.completenessJustification,
        });

        const seriesGroupId = randomUUID();
        const createdProductions: Array<typeof productions.$inferSelect> = [];

        for (const item of generatedSlots) {
          const totalDurationSec = item.scenes.reduce((acc, s) => acc + s.durationSec, 0);
          const titlePrefix = parsed.data.seriesTitle?.trim() || baseProd.title;

          const [childProd] = await tx
            .insert(productions)
            .values({
              projectId: project.id,
              title: `${titlePrefix} · ${item.slot.label}`,
              periodicity: baseProd.periodicity,
              outputFormat: 'VIDEO',
              referencePeriod: baseProd.referencePeriod,
              periodStart: baseProd.periodStart,
              periodEnd: baseProd.periodEnd,
              selectedStyle: baseProd.selectedStyle,
              selectedVoiceId: cfg.voiceConfigJson.voiceId,
              avatarMode: 'NONE',
              status: 'SCRIPT_DRAFT',
              seriesGroupId,
              seriesSlot: item.slot.slot,
              seriesSectionKey: item.slot.key,
              parentBaseProductionId: baseProd.id,
              createdBy: user.userId,
            })
            .returning();

          if (baseIndicators.length > 0) {
            await tx.insert(extractedIndicators).values(
              baseIndicators.map((ind) => ({
                projectId: project.id,
                productionId: childProd.id,
                sourceKind: ind.sourceKind,
                sourceSheetName: ind.sourceSheetName,
                sourceRowNumber: ind.sourceRowNumber,
                wasFormulaCalculated: ind.wasFormulaCalculated,
                indicatorKey: ind.indicatorKey,
                label: ind.label,
                valueText: ind.valueText,
                numericValue: ind.numericValue,
                unit: ind.unit,
                deltaText: ind.deltaText,
                category: ind.category,
                sourcePage: ind.sourcePage,
                sourceExcerpt: ind.sourceExcerpt,
                sentimentBase: ind.sentimentBase,
                isLocked: ind.isLocked,
              })),
            );
          }

          await tx.insert(validationRuns).values({
            projectId: project.id,
            productionId: childProd.id,
            overallPassed: latestValidation.overallPassed,
            checksJson: latestValidation.checksJson,
            validatedBy: user.userId,
          });

          const [sv] = await tx
            .insert(scriptVersions)
            .values({
              projectId: project.id,
              productionId: childProd.id,
              versionNumber: 1,
              origin: 'AI_INITIAL',
              changeSummary: `Roteiro modular gerado (${item.slot.label} · ${item.scenes.length} cenas)`,
              scenesJson: item.scenes,
              totalDurationSec,
              approvalStatus: 'PENDING',
              createdBy: user.userId,
            })
            .returning();

          const [updatedProd] = await tx
            .update(productions)
            .set({ currentScriptVersionId: sv.id, updatedAt: new Date() })
            .where(eq(productions.id, childProd.id))
            .returning();

          createdProductions.push(updatedProd);
        }

        await recordHistory(tx, {
          projectId: project.id,
          productionId: baseProd.id,
          actionType: 'SERIES_PACKAGE_GENERATED',
          summary: `Série modular de 5 vídeos gerada a partir de "${baseProd.title}"`,
          details: { seriesGroupId, count: createdProductions.length },
          actor: user,
          actorProjectRole: projectRole,
        });

        return { seriesGroupId, productions: createdProductions };
      });

      if ('error' in result) {
        if (result.error === 'NOT_FOUND') {
          return reply.status(404).send({ code: 'PRODUCTION_NOT_FOUND', message: 'Produção base não encontrada.' });
        }
        return reply.status(422).send({
          code: 'VALIDATION_REQUIRED',
          message: 'Valide os dados da produção base antes de gerar o pacote modular de 5 vídeos.',
        });
      }

      await recordProjectCost({
        db,
        projectId: project.id,
        productionId,
        provider: 'AI_LLM',
        operation: 'Geração modular de série (5 roteiros)',
        units: 5,
        userId: user.userId,
        metadata: { seriesGroupId: result.seriesGroupId },
      });

      return reply.status(201).send(result);
    },
  );

  // RF-05: Aprovar todos os 5 roteiros do pacote modular
  app.post(
    '/api/projects/:projectId/series/:seriesGroupId/approve-all-scripts',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { seriesGroupId } = request.params as { seriesGroupId: string };

      // Validação de permissão: apenas Aprovador ou Administrador do Projeto aprovam roteiros da série
      if (!canApproveScript(user, projectRole)) {
        return reply.status(403).send({
          code: 'FORBIDDEN_APPROVE_SCRIPT',
          message: 'Apenas Aprovador ou Administrador do Projeto podem aprovar os roteiros da série.',
        });
      }

      const approvedIds = await withProjectContext(db, project.id, async (tx) => {
        const items = await tx
          .select()
          .from(productions)
          .where(eq(productions.seriesGroupId, seriesGroupId));
        if (items.length === 0) return null;

        const out: string[] = [];
        for (const prod of items) {
          if (!prod.currentScriptVersionId) continue;
          await tx
            .update(scriptVersions)
            .set({ approvalStatus: 'APPROVED', approvedBy: user.userId, approvedAt: new Date() })
            .where(eq(scriptVersions.id, prod.currentScriptVersionId));
          await tx.insert(approvals).values({
            projectId: project.id,
            productionId: prod.id,
            stage: 'SCRIPT',
            scriptVersionId: prod.currentScriptVersionId,
            decision: 'APPROVED',
            checklistJson: { scriptReviewed: true, lockedIndicatorsIntact: true },
            decidedBy: user.userId,
          });
          await tx
            .update(productions)
            .set({ status: 'SCRIPT_APPROVED', updatedAt: new Date() })
            .where(eq(productions.id, prod.id));
          out.push(prod.id);
        }

        await recordHistory(tx, {
          projectId: project.id,
          actionType: 'SERIES_SCRIPTS_APPROVED',
          summary: `Todos os ${out.length} roteiros da série aprovados para renderização`,
          details: { seriesGroupId, productionIds: out },
          actor: user,
          actorProjectRole: projectRole,
        });

        return out;
      });

      if (!approvedIds) {
        return reply.status(404).send({ code: 'SERIES_NOT_FOUND', message: 'Série não encontrada.' });
      }

      return reply.send({ seriesGroupId, approvedProductionIds: approvedIds });
    },
  );

  // RF-07: Enfileirar renderização em lote dos 5 vídeos da série (Versão A ou Versão B)
  app.post(
    '/api/projects/:projectId/series/:seriesGroupId/render-all',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { seriesGroupId } = request.params as { seriesGroupId: string };

      // Validação de permissão para enfileirar renderização em lote
      if (!canEditProduction(user, projectRole)) {
        return reply.status(403).send({ code: 'FORBIDDEN_RENDER', message: 'Sem permissão para renderizar série.' });
      }

      const parsed = RenderSeriesPackageSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }

      // Trava obrigatória: bloqueia avatar cartoon/anime em projetos externos de clientes
      if (parsed.data.avatarMode === 'CARTOON_ANIME' && !project.isInternal) {
        assertAvatarAllowedForProject({
          isInternalProject: project.isInternal,
          avatarMode: parsed.data.avatarMode,
        });
      }

      const queued = await withProjectContext(db, project.id, async (tx) => {
        const [cfg] = await tx
          .select()
          .from(projectConfigs)
          .where(eq(projectConfigs.projectId, project.id))
          .limit(1);
        assertDualBranding(cfg.brandKitJson);
        assertAvatarAllowedForProject({
          isInternalProject: project.isInternal,
          avatarMode: parsed.data.avatarMode,
          avatarEnabled: cfg.avatarEnabled,
          allowInternalCartoonAvatar: cfg.allowInternalCartoonAvatar,
          allowHeygenRealistic: cfg.allowHeygenRealistic,
        });

        const items = await tx
          .select()
          .from(productions)
          .where(eq(productions.seriesGroupId, seriesGroupId))
          .orderBy(asc(productions.seriesSlot));
        if (items.length === 0) return { error: 'NOT_FOUND' as const };

        const jobs: Array<typeof renderJobs.$inferSelect> = [];
        for (const prod of items) {
          if (!prod.currentScriptVersionId) return { error: 'SCRIPT_APPROVAL_REQUIRED' as const };
          const [script] = await tx
            .select()
            .from(scriptVersions)
            .where(eq(scriptVersions.id, prod.currentScriptVersionId))
            .limit(1);
          if (!script || script.approvalStatus !== 'APPROVED') {
            return { error: 'SCRIPT_APPROVAL_REQUIRED' as const };
          }

          const [job] = await tx
            .insert(renderJobs)
            .values({
              projectId: project.id,
              productionId: prod.id,
              scriptVersionId: script.id,
              voiceId: parsed.data.voiceId,
              visualStyle: parsed.data.visualStyle,
              outputFormat: parsed.data.outputFormat,
              aspectRatio: parsed.data.aspectRatio,
              renderVersion: parsed.data.renderVersion,
              autoDucking: parsed.data.autoDucking,
              avatarMode: parsed.data.avatarMode,
              avatarPlacement: parsed.data.avatarPlacement,
              lightPresenceMode: parsed.data.lightPresenceMode,
              heygenAvatarId: parsed.data.heygenAvatarId ?? cfg.heygenAvatarId ?? null,
              status: 'QUEUED',
              progress: 5,
              stageMessage: 'Job da série adicionado à fila',
              dualBrandingApplied: true,
              requestedBy: user.userId,
            })
            .returning();

          await tx
            .update(productions)
            .set({
              status: 'RENDER_QUEUED',
              selectedVoiceId: parsed.data.voiceId,
              selectedStyle: parsed.data.visualStyle,
              outputFormat: parsed.data.outputFormat,
              avatarMode: parsed.data.avatarMode,
              currentRenderJobId: job.id,
              updatedAt: new Date(),
            })
            .where(eq(productions.id, prod.id));

          jobs.push(job);
        }

        return { renderJobs: jobs };
      });

      if ('error' in queued) {
        if (queued.error === 'NOT_FOUND') {
          return reply.status(404).send({ code: 'SERIES_NOT_FOUND', message: 'Série não encontrada.' });
        }
        return reply.status(422).send({
          code: 'SCRIPT_APPROVAL_REQUIRED',
          message: 'Aprove todos os 5 roteiros antes de renderizar o pacote da série.',
        });
      }

      for (const job of queued.renderJobs) {
        deps.renderQueue.enqueue({
          renderJobId: job.id,
          projectId: project.id,
          actor: user,
          actorRole: projectRole,
        });
      }

      return reply.status(202).send(queued);
    },
  );

  // RF-08: Aprovação final em lote dos 5 vídeos renderizados da série
  app.post(
    '/api/projects/:projectId/series/:seriesGroupId/approve-batch',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { seriesGroupId } = request.params as { seriesGroupId: string };

      // Validação de permissão: apenas Aprovador ou Administrador do Projeto podem aprovar vídeos finais em lote
      if (!canApproveFinalVideo(user, projectRole)) {
        return reply.status(403).send({
          code: 'FORBIDDEN_APPROVE_FINAL',
          message: 'Apenas Aprovador ou Administrador podem realizar aprovação final em lote (RF-08).',
        });
      }

      const parsed = BatchApproveSeriesSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }

      const result = await withProjectContext(db, project.id, async (tx) => {
        const items = await tx
          .select()
          .from(productions)
          .where(eq(productions.seriesGroupId, seriesGroupId))
          .orderBy(asc(productions.seriesSlot));
        if (items.length === 0) return { error: 'NOT_FOUND' as const };

        const approvedIds: string[] = [];
        for (const prod of items) {
          if (!prod.currentRenderJobId || !prod.currentScriptVersionId) {
            return { error: 'RENDER_INCOMPLETE' as const };
          }
          const [job] = await tx
            .select()
            .from(renderJobs)
            .where(eq(renderJobs.id, prod.currentRenderJobId))
            .limit(1);
          if (!job || job.status !== 'COMPLETED') {
            return { error: 'RENDER_INCOMPLETE' as const };
          }

          await tx.insert(approvals).values({
            projectId: project.id,
            productionId: prod.id,
            stage: 'FINAL_VIDEO',
            scriptVersionId: job.scriptVersionId,
            renderJobId: job.id,
            decision: 'APPROVED',
            checklistJson: parsed.data.checklist,
            notes: parsed.data.notes ?? 'Aprovação em lote do pacote modular (RF-08)',
            decidedBy: user.userId,
          });

          await tx
            .update(productions)
            .set({ status: 'FINAL_APPROVED', updatedAt: new Date() })
            .where(eq(productions.id, prod.id));

          approvedIds.push(prod.id);
        }

        await recordHistory(tx, {
          projectId: project.id,
          actionType: 'SERIES_BATCH_FINAL_APPROVED',
          summary: `Aprovação final em lote concluída para ${approvedIds.length} vídeos da série (RF-08)`,
          details: { seriesGroupId, approvedProductionIds: approvedIds },
          actor: user,
          actorProjectRole: projectRole,
        });

        return { seriesGroupId, approvedProductionIds: approvedIds };
      });

      if ('error' in result) {
        if (result.error === 'NOT_FOUND') {
          return reply.status(404).send({ code: 'SERIES_NOT_FOUND', message: 'Série não encontrada.' });
        }
        return reply.status(422).send({
          code: 'RENDER_INCOMPLETE',
          message: 'Todos os vídeos do pacote devem concluir a renderização antes da aprovação final em lote.',
        });
      }

      return reply.send(result);
    },
  );
}
