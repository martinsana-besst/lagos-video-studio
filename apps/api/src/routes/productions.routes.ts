/**
 * Rotas de ciclo de vida das produções dentro de um projeto.
 *
 * Regras de negócio e segurança:
 * - Todos os endpoints exigem autenticação (`requireAuth`) e acesso ao projeto (`requireProjectAccess`), com isolamento RLS (`withProjectContext`).
 * - Perfil `CLIENTE_VIEW` (`isClientViewOnly`) só visualiza produções nos status `FINAL_APPROVED` ou `EXPORTED`.
 * - Criação e ingestão exigem `canEditProduction` e respeitam travas de configuração do projeto (`SETUP_PENDING`, periodicidades, formatos e estilos permitidos).
 * - Exclusão exige `canDeleteProduction`, limpa objetos no Storage e preserva registro permanente de auditoria no histórico do projeto.
 */
import { createHash } from 'node:crypto';
import { and, asc, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  canDeleteProduction,
  canEditProduction,
  CreateProductionSchema,
  DAYS_OF_WEEK,
  isClientViewOnly,
  LinkQuarterlySourcesSchema,
} from '@lagos/shared';
import type { DatabaseClient } from '../db/client.js';
import { withProjectContext } from '../db/rls.js';
import {
  approvals,
  changeHistory,
  exportRecords,
  extractedIndicators,
  productionAnalytics,
  productions,
  productionSources,
  projectConfigs,
  renderJobs,
  scriptVersions,
  sourceDocuments,
  spreadsheetImports,
  validationRuns,
} from '../db/schema.js';
import { buildRequireAuth } from '../middleware/auth.js';
import { buildRequireProjectAccess } from '../middleware/project-access.js';
import type { AiProvider } from '../providers/ai.provider.js';
import {
  generateSampleDailyPdf,
  generateSampleFebrabanMonthlyPdf,
  type PdfProvider,
} from '../providers/pdf.provider.js';
import type { StorageProvider } from '../providers/storage.provider.js';
import { rebuildProductionSourcesAndAnalytics } from '../services/consolidation.service.js';
import { recordHistory } from '../services/history.service.js';

/**
 * Registra as rotas de gerenciamento de produções, ingestão de PDFs, consolidação trimestral, histórico e exclusão.
 */
export function registerProductionRoutes(
  app: FastifyInstance,
  db: DatabaseClient,
  jwtSecret: string,
  deps: {
    storage: StorageProvider;
    pdf: PdfProvider;
    ai: AiProvider;
  },
) {
  const requireAuth = buildRequireAuth(jwtSecret);
  const requireProjectAccess = buildRequireProjectAccess(db);

  // Lista produções do projeto com isolamento RLS; perfil Cliente visualiza apenas produções aprovadas ou exportadas
  app.get(
    '/api/projects/:projectId/productions',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const rows = await withProjectContext(db, project.id, (tx) =>
        tx.select().from(productions).orderBy(desc(productions.updatedAt)),
      );
      const filtered = isClientViewOnly(user, projectRole)
        ? rows.filter((p) => p.status === 'FINAL_APPROVED' || p.status === 'EXPORTED')
        : rows;
      return reply.send({ productions: filtered });
    },
  );

  // Cria nova produção validando permissão de edição, status do projeto e regras de periodicidade/formato/estilo
  app.post(
    '/api/projects/:projectId/productions',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      // Validação de permissão: perfil somente leitura não pode criar produções
      if (!canEditProduction(user, projectRole)) {
        return reply.status(403).send({
          code: 'FORBIDDEN_CREATE_PRODUCTION',
          message: 'Seu perfil neste projeto é somente leitura.',
        });
      }

      const parsed = CreateProductionSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }

      const created = await withProjectContext(db, project.id, async (tx) => {
        if (project.status === 'SETUP_PENDING') {
          return { error: 'PROJECT_SETUP_PENDING' as const };
        }

        const [cfg] = await tx
          .select()
          .from(projectConfigs)
          .where(eq(projectConfigs.projectId, project.id))
          .limit(1);

        if (!cfg.enabledPeriodicities.includes(parsed.data.periodicity)) {
          return { error: 'PERIODICITY_DISABLED' as const };
        }

        const outputFormat = parsed.data.outputFormat ?? (cfg.defaultFormat as any) ?? 'VIDEO';
        if (!(cfg.allowedFormats ?? ['VIDEO']).includes(outputFormat)) {
          return { error: 'FORMAT_NOT_ALLOWED' as const };
        }

        const selectedStyle = parsed.data.selectedStyle ?? cfg.defaultStyle;
        if (!cfg.allowedStyles.includes(selectedStyle)) {
          return { error: 'STYLE_NOT_ALLOWED' as const };
        }

        const [prod] = await tx
          .insert(productions)
          .values({
            projectId: project.id,
            title: parsed.data.title.trim(),
            periodicity: parsed.data.periodicity,
            outputFormat,
            referencePeriod: parsed.data.referencePeriod.trim(),
            periodStart: parsed.data.periodStart ?? null,
            periodEnd: parsed.data.periodEnd ?? null,
            selectedStyle,
            selectedVoiceId: cfg.voiceConfigJson.voiceId,
            avatarMode: 'NONE',
            status: 'DRAFT_UPLOAD',
            createdBy: user.userId,
          })
          .returning();

        await recordHistory(tx, {
          projectId: project.id,
          productionId: prod.id,
          actionType: 'PRODUCTION_CREATED',
          summary: `Produção "${prod.title}" (${prod.periodicity} · ${prod.outputFormat} · ${prod.referencePeriod}) criada`,
          details: { periodicity: prod.periodicity, outputFormat: prod.outputFormat, style: prod.selectedStyle },
          actor: user,
          actorProjectRole: projectRole,
        });

        return { production: prod };
      });

      if ('error' in created) {
        if (created.error === 'PROJECT_SETUP_PENDING') {
          return reply.status(422).send({
            code: 'PROJECT_SETUP_PENDING',
            message:
              'Projeto ainda possui campos "A definir". Complete e ative a configuração antes de iniciar produções.',
          });
        }
        if (created.error === 'FORMAT_NOT_ALLOWED') {
          return reply.status(400).send({
            code: 'FORMAT_NOT_ALLOWED',
            message: 'Formato de saída não permitido nas configurações deste projeto (RF-F03).',
          });
        }
        if (created.error === 'STYLE_NOT_ALLOWED') {
          return reply.status(400).send({
            code: 'STYLE_NOT_ALLOWED',
            message: 'Estilo visual não permitido nas configurações deste projeto (RF-F03).',
          });
        }
        return reply.status(400).send({
          code: 'PERIODICITY_DISABLED',
          message: 'Periodicidade não habilitada nas configurações deste projeto.',
        });
      }

      return reply.status(201).send(created);
    },
  );

  // Consulta detalhes completos da produção (documentos, planilhas, indicadores, roteiros, renders, aprovações e histórico)
  app.get(
    '/api/projects/:projectId/productions/:productionId',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };

      const detail = await withProjectContext(db, project.id, async (tx) => {
        const [production] = await tx
          .select()
          .from(productions)
          .where(eq(productions.id, productionId))
          .limit(1);
        if (!production) return null;
        // Trava de visibilidade: perfil Cliente não acessa produções em rascunho ou revisão interna
        if (
          isClientViewOnly(user, projectRole) &&
          production.status !== 'FINAL_APPROVED' &&
          production.status !== 'EXPORTED'
        ) {
          return 'CLIENT_FORBIDDEN' as const;
        }

        const [config] = await tx
          .select()
          .from(projectConfigs)
          .where(eq(projectConfigs.projectId, project.id))
          .limit(1);
        const documents = await tx
          .select()
          .from(sourceDocuments)
          .where(eq(sourceDocuments.productionId, productionId))
          .orderBy(asc(sourceDocuments.dayOfWeek), desc(sourceDocuments.createdAt));
        const sheetImports = await tx
          .select()
          .from(spreadsheetImports)
          .where(eq(spreadsheetImports.productionId, productionId))
          .orderBy(asc(spreadsheetImports.dayOfWeek), desc(spreadsheetImports.createdAt));
        const quarterlySources = await tx
          .select()
          .from(productionSources)
          .where(eq(productionSources.parentProductionId, productionId))
          .orderBy(asc(productionSources.monthSlot));
        const monthlyCandidates = await tx
          .select()
          .from(productions)
          .where(
            and(eq(productions.projectId, project.id), eq(productions.periodicity, 'MONTHLY')),
          )
          .orderBy(desc(productions.createdAt));
        const indicators = await tx
          .select()
          .from(extractedIndicators)
          .where(eq(extractedIndicators.productionId, productionId));
        const validations = await tx
          .select()
          .from(validationRuns)
          .where(eq(validationRuns.productionId, productionId))
          .orderBy(desc(validationRuns.createdAt));
        const [analytics] = await tx
          .select()
          .from(productionAnalytics)
          .where(eq(productionAnalytics.productionId, productionId))
          .limit(1);
        const scripts = await tx
          .select()
          .from(scriptVersions)
          .where(eq(scriptVersions.productionId, productionId))
          .orderBy(desc(scriptVersions.versionNumber));
        const jobs = await tx
          .select()
          .from(renderJobs)
          .where(eq(renderJobs.productionId, productionId))
          .orderBy(desc(renderJobs.createdAt));
        const approvalList = await tx
          .select()
          .from(approvals)
          .where(eq(approvals.productionId, productionId))
          .orderBy(desc(approvals.decidedAt));
        const exportsList = await tx
          .select()
          .from(exportRecords)
          .where(eq(exportRecords.productionId, productionId))
          .orderBy(desc(exportRecords.exportedAt));
        const history = await tx
          .select()
          .from(changeHistory)
          .where(eq(changeHistory.productionId, productionId))
          .orderBy(desc(changeHistory.createdAt));

        return {
          production,
          config,
          documents,
          spreadsheetImports: sheetImports,
          quarterlySources,
          monthlyCandidates,
          indicators,
          latestValidation: validations[0] ?? null,
          analytics: analytics ?? null,
          scripts,
          renderJobs: jobs,
          approvals: approvalList,
          exports: exportsList,
          history,
        };
      });

      if (detail === 'CLIENT_FORBIDDEN') {
        return reply.status(403).send({
          code: 'CLIENT_VIEW_ONLY_APPROVED',
          message: 'Perfil Cliente visualiza apenas vídeos com aprovação final.',
        });
      }

      if (!detail) {
        return reply.status(404).send({ code: 'PRODUCTION_NOT_FOUND', message: 'Produção não encontrada neste projeto.' });
      }

      return reply.send(detail);
    },
  );

  // Função auxiliar interna para extrair texto do PDF, persistir no Storage, segmentar via IA e recalcular validação/analytics
  async function ingestPdfBuffer(params: {
    projectId: string;
    projectName: string;
    productionId: string;
    filename: string;
    pdfBuffer: Buffer;
    dayOfWeek: number | null;
    documentDate: string | null;
    user: NonNullable<typeof requestUserPlaceholder>;
    projectRole: any;
  }) {
    const sha256Hash = createHash('sha256').update(params.pdfBuffer).digest('hex');
    const extracted = await deps.pdf.extractPages(params.pdfBuffer);

    const stored = await deps.storage.putObject({
      projectId: params.projectId,
      category: 'pdfs',
      productionId: params.productionId,
      filename: `${Date.now()}_${params.filename}`,
      body: params.pdfBuffer,
      contentType: 'application/pdf',
    });

    return withProjectContext(db, params.projectId, async (tx) => {
      const [production] = await tx
        .select()
        .from(productions)
        .where(eq(productions.id, params.productionId))
        .limit(1);
      if (!production) return null;

      const analysis = await deps.ai.analyzeAndSegmentPdf({
        projectName: params.projectName,
        referencePeriod: production.referencePeriod,
        pages: extracted.pages,
      });

      // No modo semanal, substitui apenas o slot do mesmo dia (1..7); no mensal, substitui o anterior
      if (production.periodicity === 'WEEKLY' && params.dayOfWeek !== null) {
        await tx
          .delete(sourceDocuments)
          .where(
            and(
              eq(sourceDocuments.productionId, params.productionId),
              eq(sourceDocuments.dayOfWeek, params.dayOfWeek),
            ),
          );
      } else if (production.periodicity !== 'WEEKLY') {
        await tx
          .delete(sourceDocuments)
          .where(eq(sourceDocuments.productionId, params.productionId));
      }

      const [doc] = await tx
        .insert(sourceDocuments)
        .values({
          projectId: params.projectId,
          productionId: params.productionId,
          filename: params.filename,
          storageKey: stored.key,
          fileSizeBytes: params.pdfBuffer.length,
          sha256Hash,
          pageCount: extracted.pageCount,
          dayOfWeek: params.dayOfWeek,
          documentDate: params.documentDate,
          extractedPagesJson: extracted.pages,
          segmentsJson: analysis.segments,
          uploadedBy: params.user.userId,
        })
        .returning();

      const rebuilt = await rebuildProductionSourcesAndAnalytics(tx, {
        projectId: params.projectId,
        projectName: params.projectName,
        productionId: params.productionId,
        actorUserId: params.user.userId,
        ai: deps.ai,
      });

      const dayLabel = params.dayOfWeek
        ? DAYS_OF_WEEK.find((d) => d.day === params.dayOfWeek)?.label ?? `Dia ${params.dayOfWeek}`
        : null;

      await recordHistory(tx, {
        projectId: params.projectId,
        productionId: params.productionId,
        actionType: 'PDF_UPLOADED_AND_SEGMENTED',
        summary: `PDF "${params.filename}"${dayLabel ? ` (${dayLabel})` : ''} (${extracted.pageCount} págs.) segmentado em ${analysis.segments.length} blocos`,
        details: {
          documentId: doc.id,
          storageKey: stored.key,
          dayOfWeek: params.dayOfWeek,
          indicatorsCount: rebuilt.indicators.length,
        },
        actor: params.user,
        actorProjectRole: params.projectRole,
      });

      await recordHistory(tx, {
        projectId: params.projectId,
        productionId: params.productionId,
        actionType: 'DATA_VALIDATED',
        summary: rebuilt.validation.overallPassed
          ? 'Validação automática concluída com conformidade'
          : 'Validação automática apontou pendências bloqueantes',
        details: {
          overallPassed: rebuilt.validation.overallPassed,
          checks: rebuilt.validation.checksJson,
        },
        actor: params.user,
        actorProjectRole: params.projectRole,
      });

      return {
        document: doc,
        indicators: rebuilt.indicators,
        validation: rebuilt.validation,
        analytics: rebuilt.analytics,
      };
    });
  }

  const requestUserPlaceholder = null as import('@lagos/shared').AuthUserContext | null;

  // RF-D01 / RF-D05 / RF-D06 / RF-A01: Upload de PDF (mensal ou diário seg–dom via ?dayOfWeek=1..7)
  app.post(
    '/api/projects/:projectId/productions/:productionId/pdf',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };
      const query = request.query as { dayOfWeek?: string; documentDate?: string };

      // Validação de permissão: exige perfil com capacidade de edição para envio de PDFs
      if (!canEditProduction(user, projectRole)) {
        return reply.status(403).send({ code: 'FORBIDDEN_UPLOAD', message: 'Sem permissão para enviar PDFs.' });
      }

      const dayOfWeek = query.dayOfWeek ? Number(query.dayOfWeek) : null;
      if (dayOfWeek !== null && (Number.isNaN(dayOfWeek) || dayOfWeek < 1 || dayOfWeek > 7)) {
        return reply.status(400).send({
          code: 'INVALID_DAY_OF_WEEK',
          message: 'dayOfWeek deve estar entre 1 (Segunda) e 7 (Domingo).',
        });
      }

      const file = await request.file();
      if (!file) {
        return reply.status(400).send({ code: 'FILE_REQUIRED', message: 'Envie um arquivo PDF no campo file.' });
      }

      const pdfBuffer = await file.toBuffer();
      if (pdfBuffer.length === 0) {
        return reply.status(400).send({ code: 'EMPTY_FILE', message: 'O arquivo PDF está vazio.' });
      }

      const result = await ingestPdfBuffer({
        projectId: project.id,
        projectName: project.name,
        productionId,
        filename: file.filename || 'relatorio.pdf',
        pdfBuffer,
        dayOfWeek,
        documentDate: query.documentDate ?? null,
        user,
        projectRole,
      });

      if (!result) {
        return reply.status(404).send({ code: 'PRODUCTION_NOT_FOUND', message: 'Produção não encontrada.' });
      }

      return reply.status(201).send(result);
    },
  );

  // Carregamento rápido do PDF mensal demonstrativo FEBRABAN (gerado com pdf-lib)
  app.post(
    '/api/projects/:projectId/productions/:productionId/load-sample-pdf',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };

      // Validação de permissão para carga do PDF demonstrativo
      if (!canEditProduction(user, projectRole)) {
        return reply.status(403).send({ code: 'FORBIDDEN_UPLOAD', message: 'Sem permissão para carregar PDF.' });
      }

      const pdfBuffer = await generateSampleFebrabanMonthlyPdf();
      const result = await ingestPdfBuffer({
        projectId: project.id,
        projectName: project.name,
        productionId,
        filename: 'FEBRABAN_Relatorio_Mensal_Setembro_2026.pdf',
        pdfBuffer,
        dayOfWeek: null,
        documentDate: '2026-09-30',
        user,
        projectRole,
      });

      if (!result) {
        return reply.status(404).send({ code: 'PRODUCTION_NOT_FOUND', message: 'Produção não encontrada.' });
      }

      return reply.status(201).send(result);
    },
  );

  // RF-D05: Carregamento rápido de até 7 PDFs diários (seg–dom) para demonstração semanal
  app.post(
    '/api/projects/:projectId/productions/:productionId/load-sample-weekly-pdfs',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };
      const body = (request.body || {}) as { days?: number[] };
      const days =
        Array.isArray(body.days) && body.days.length > 0 ? body.days : [1, 2, 3, 4, 5, 6, 7];

      // Validação de permissão para carga dos PDFs semanais demonstrativos
      if (!canEditProduction(user, projectRole)) {
        return reply.status(403).send({ code: 'FORBIDDEN_UPLOAD', message: 'Sem permissão.' });
      }

      let lastResult: Awaited<ReturnType<typeof ingestPdfBuffer>> = null;
      for (const dayNum of days) {
        const dayMeta = DAYS_OF_WEEK.find((d) => d.day === dayNum);
        if (!dayMeta) continue;
        const mentions = 160 + dayNum * 25;
        const pos = 22 + dayNum;
        const neg = 12;
        const neu = 100 - pos - neg;
        const dateStr = `2026-11-${String(29 + dayNum > 30 ? dayNum - 1 : 29 + dayNum).padStart(2, '0')}`;

        const pdfBuffer = await generateSampleDailyPdf({
          clientName: project.clientName,
          dayOfWeek: dayNum,
          dayLabel: dayMeta.label,
          dateStr,
          mentions,
          positivePct: pos,
          neutralPct: neu,
          negativePct: neg,
        });

        lastResult = await ingestPdfBuffer({
          projectId: project.id,
          projectName: project.name,
          productionId,
          filename: `${project.slug}_${dayMeta.key}.pdf`,
          pdfBuffer,
          dayOfWeek: dayNum,
          documentDate: dateStr,
          user,
          projectRole,
        });
      }

      if (!lastResult) {
        return reply.status(404).send({ code: 'PRODUCTION_NOT_FOUND', message: 'Produção não encontrada.' });
      }

      return reply.status(201).send(lastResult);
    },
  );

  // Consolidação Trimestral: vincula produções Mensais do mesmo projeto (slots 1..3)
  app.post(
    '/api/projects/:projectId/productions/:productionId/quarterly-sources',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };

      // Validação de permissão para consolidação trimestral
      if (!canEditProduction(user, projectRole)) {
        return reply.status(403).send({ code: 'FORBIDDEN', message: 'Sem permissão para consolidar trimestre.' });
      }

      const parsed = LinkQuarterlySourcesSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }

      const result = await withProjectContext(db, project.id, async (tx) => {
        const [production] = await tx
          .select()
          .from(productions)
          .where(eq(productions.id, productionId))
          .limit(1);
        if (!production || production.periodicity !== 'QUARTERLY') {
          return { error: 'NOT_QUARTERLY' as const };
        }

        for (const src of parsed.data.sources) {
          const [srcProd] = await tx
            .select()
            .from(productions)
            .where(eq(productions.id, src.sourceProductionId))
            .limit(1);
          if (!srcProd || srcProd.periodicity !== 'MONTHLY') {
            return { error: 'INVALID_MONTHLY_SOURCE' as const };
          }
        }

        await tx
          .delete(productionSources)
          .where(eq(productionSources.parentProductionId, productionId));

        const insertedSources = await tx
          .insert(productionSources)
          .values(
            parsed.data.sources.map((s) => ({
              projectId: project.id,
              parentProductionId: productionId,
              sourceProductionId: s.sourceProductionId,
              monthSlot: s.monthSlot,
              monthLabel: s.monthLabel,
            })),
          )
          .returning();

        const rebuilt = await rebuildProductionSourcesAndAnalytics(tx, {
          projectId: project.id,
          projectName: project.name,
          productionId,
          actorUserId: user.userId,
          ai: deps.ai,
        });

        await recordHistory(tx, {
          projectId: project.id,
          productionId,
          actionType: 'QUARTERLY_SOURCES_CONSOLIDATED',
          summary: `Trimestre consolidado a partir de ${insertedSources.length}/3 relatórios mensais`,
          details: { sources: parsed.data.sources },
          actor: user,
          actorProjectRole: projectRole,
        });

        return {
          quarterlySources: insertedSources,
          ...rebuilt,
        };
      });

      if ('error' in result) {
        return reply.status(400).send({
          code: result.error,
          message:
            result.error === 'NOT_QUARTERLY'
              ? 'Produção não é trimestral.'
              : 'Cada origem trimestral deve ser uma produção mensal do mesmo projeto.',
        });
      }

      return reply.status(201).send(result);
    },
  );

  // RF-V05: Histórico de alterações com autor e data
  app.get(
    '/api/projects/:projectId/productions/:productionId/history',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const { project } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };

      const history = await withProjectContext(db, project.id, (tx) =>
        tx
          .select()
          .from(changeHistory)
          .where(eq(changeHistory.productionId, productionId))
          .orderBy(desc(changeHistory.createdAt)),
      );

      return reply.send({ history });
    },
  );

  // RF-V05 / Limpeza: Excluir produção e remover arquivos renderizados/áudios/documentos do Storage
  app.delete(
    '/api/projects/:projectId/productions/:productionId',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };

      if (!canDeleteProduction(user, projectRole)) {
        return reply.status(403).send({
          code: 'FORBIDDEN_DELETE_PRODUCTION',
          message: 'Apenas Analista, Gestão de Projetos ou Administrador podem excluir produções.',
        });
      }

      const found = await withProjectContext(db, project.id, async (tx) => {
        const [prod] = await tx
          .select()
          .from(productions)
          .where(eq(productions.id, productionId))
          .limit(1);
        if (!prod) return null;

        const jobs = await tx
          .select({ outputVideoStorageKey: renderJobs.outputVideoStorageKey })
          .from(renderJobs)
          .where(eq(renderJobs.productionId, productionId));
        return { prod, jobs };
      });

      if (!found) {
        return reply.status(404).send({ code: 'PRODUCTION_NOT_FOUND', message: 'Produção não encontrada.' });
      }

      let deletedFilesCount = await deps.storage.deleteProductionObjects(project.id, productionId);
      for (const j of found.jobs) {
        if (j.outputVideoStorageKey) {
          try {
            const removedExtra = await deps.storage.deleteObject(project.id, j.outputVideoStorageKey);
            if (removedExtra) deletedFilesCount += 1;
          } catch {
            // já removido pela pasta da produção
          }
        }
      }

      await withProjectContext(db, project.id, async (tx) => {
        // Desvincula referências circulares antes da exclusão em cascata
        await tx
          .update(productions)
          .set({ currentScriptVersionId: null, currentRenderJobId: null })
          .where(eq(productions.id, productionId));

        await tx.delete(productions).where(eq(productions.id, productionId));

        // Registra auditoria permanente no nível do projeto (productionId: null após exclusão)
        await recordHistory(tx, {
          projectId: project.id,
          productionId: null,
          actionType: 'PRODUCTION_DELETED',
          summary: `Produção "${found.prod.title}" (${found.prod.referencePeriod}) excluída por ${user.name} (${deletedFilesCount} arquivo(s) removidos do storage)`,
          details: {
            deletedProductionId: productionId,
            title: found.prod.title,
            referencePeriod: found.prod.referencePeriod,
            periodicity: found.prod.periodicity,
            outputFormat: found.prod.outputFormat,
            statusAtDeletion: found.prod.status,
            deletedFilesCount,
          },
          actor: user,
          actorProjectRole: projectRole,
        });
      });

      return reply.send({
        deleted: true,
        productionId,
        deletedFilesCount,
      });
    },
  );
}
