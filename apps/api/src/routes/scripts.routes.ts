/**
 * Rotas de geração, edição, ajuste de velocidade (`speechRate`), comparação e aprovação de roteiros.
 *
 * Regras de negócio e travas obrigatórias:
 * - Geração e edição (`generate-script`, `prompt-edit`, `manual-edit`, `speech-rate`, `DELETE /scripts`) exigem `canEditProduction`.
 * - Aprovação humana do roteiro (`approve-script`) é obrigatória antes da renderização (RF-V03) e restrita a `canApproveScript`.
 * - Bloqueia geração quando há planilhas com erros estruturais (`INVALID_BLOCKED`), avisos não confirmados,
 *   validação pendente ou período semanal/trimestral incompleto sem justificativa/política permissiva.
 * - Edição manual preserva indicadores travados (`lockedIndicators`) e citações de origem (`sourceCitation`).
 * - Controle de velocidade (`speechRate`) limitado estritamente via `clampSpeechRate` (0.75x a 1.50x).
 * - Todo acesso e persistência de produção/roteiro ocorre sob isolamento RLS (`withProjectContext`).
 */
import { desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  canApproveScript,
  canEditProduction,
  clampSpeechRate,
  GenerateScriptBodySchema,
  ManualScriptEditSchema,
  type Periodicity,
  PromptEditSchema,
  UpdateSpeechRateSchema,
} from '@lagos/shared';
import type { DatabaseClient } from '../db/client.js';
import { withProjectContext } from '../db/rls.js';
import {
  approvals,
  extractedIndicators,
  productionAnalytics,
  productions,
  projectConfigs,
  scriptVersions,
  sourceDocuments,
  spreadsheetImports,
  validationRuns,
} from '../db/schema.js';
import { buildRequireAuth } from '../middleware/auth.js';
import { buildRequireProjectAccess } from '../middleware/project-access.js';
import type { AiProvider, PdfSegment } from '../providers/ai.provider.js';
import { recordProjectCost } from '../services/cost-tracker.service.js';
import { recordHistory } from '../services/history.service.js';
import { compareScriptVersions } from '../services/version-diff.service.js';

/**
 * Registra as rotas de geração, sugestões de prompt, edição, ajuste de velocidade, comparação e aprovação de roteiros.
 */
export function registerScriptRoutes(
  app: FastifyInstance,
  db: DatabaseClient,
  jwtSecret: string,
  ai: AiProvider,
) {
  const requireAuth = buildRequireAuth(jwtSecret);
  const requireProjectAccess = buildRequireProjectAccess(db);

  // RF-R01 / RF-R02 / RF-R06 / RF-D01e: Gerar roteiro em cenas a partir dos dados validados
  app.post(
    '/api/projects/:projectId/productions/:productionId/generate-script',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };

      // Validação de permissão: exige perfil com capacidade de edição para gerar roteiro
      if (!canEditProduction(user, projectRole)) {
        return reply.status(403).send({ code: 'FORBIDDEN_GENERATE_SCRIPT', message: 'Sem permissão para gerar roteiro.' });
      }

      const parsedBody = GenerateScriptBodySchema.safeParse(request.body ?? {});
      if (!parsedBody.success) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsedBody.error.issues });
      }
      const body = parsedBody.data;

      const result = await withProjectContext(db, project.id, async (tx) => {
        const [production] = await tx
          .select()
          .from(productions)
          .where(eq(productions.id, productionId))
          .limit(1);
        if (!production) return { error: 'NOT_FOUND' as const };

        const [cfg] = await tx
          .select()
          .from(projectConfigs)
          .where(eq(projectConfigs.projectId, project.id))
          .limit(1);

        // 1. Verificar erros bloqueantes de planilha (ex.: coluna faltando, célula vazia, fórmula sem cálculo)
        const sheetImports = await tx
          .select()
          .from(spreadsheetImports)
          .where(eq(spreadsheetImports.productionId, productionId));

        const invalidSheets = sheetImports.filter((s) => s.validationStatus === 'INVALID_BLOCKED');
        if (invalidSheets.length > 0) {
          return {
            error: 'SPREADSHEET_VALIDATION_FAILED' as const,
            issues: invalidSheets.flatMap((s) => s.issuesJson.filter((i) => i.severity === 'ERROR')),
          };
        }

        // 2. Verificar avisos de planilha (ex.: valor calculado de fórmula) pendentes de confirmação
        const unackedWarnings = sheetImports.filter(
          (s) => s.validationStatus === 'VALID_WITH_WARNINGS' && !s.warningsAcknowledged,
        );
        if (unackedWarnings.length > 0) {
          if (body.acknowledgeSpreadsheetWarnings) {
            await tx
              .update(spreadsheetImports)
              .set({ warningsAcknowledged: true })
              .where(eq(spreadsheetImports.productionId, productionId));
          } else {
            return {
              error: 'SPREADSHEET_WARNINGS_ACK_REQUIRED' as const,
              warnings: unackedWarnings.flatMap((s) =>
                s.issuesJson.filter((i) => i.severity === 'WARNING'),
              ),
            };
          }
        }

        // 3. Verificar validação geral e existência de indicadores
        const [latestValidation] = await tx
          .select()
          .from(validationRuns)
          .where(eq(validationRuns.productionId, productionId))
          .orderBy(desc(validationRuns.createdAt))
          .limit(1);

        const indicators = await tx
          .select()
          .from(extractedIndicators)
          .where(eq(extractedIndicators.productionId, productionId));

        if (!latestValidation || !latestValidation.overallPassed || indicators.length === 0) {
          return { error: 'VALIDATION_REQUIRED' as const };
        }

        // 4. Verificar completude do Semanal (7 dias seg-dom) e Trimestral (3 meses)
        const [analytics] = await tx
          .select()
          .from(productionAnalytics)
          .where(eq(productionAnalytics.productionId, productionId))
          .limit(1);

        const completeness = analytics?.completenessJson;
        if (
          completeness &&
          !completeness.isComplete &&
          (production.periodicity === 'WEEKLY' || production.periodicity === 'QUARTERLY')
        ) {
          if (cfg.incompletePeriodPolicy === 'STRICT_BLOCK') {
            return {
              error: 'INCOMPLETE_PERIOD_BLOCKED' as const,
              completeness,
            };
          }

          if (!production.completenessConfirmed) {
            if (!body.confirmIncomplete || !body.justification?.trim()) {
              return {
                error: 'INCOMPLETE_PERIOD_DECISION_REQUIRED' as const,
                completeness,
              };
            }

            await tx
              .update(productions)
              .set({
                completenessConfirmed: true,
                completenessJustification: body.justification.trim(),
                completenessConfirmedBy: user.userId,
              })
              .where(eq(productions.id, productionId));

            await recordHistory(tx, {
              projectId: project.id,
              productionId,
              actionType: 'INCOMPLETE_PERIOD_CONFIRMED',
              summary: `Prosseguido com ${production.periodicity} incompleto (${completeness.presentCount}/${completeness.expectedCount}): "${body.justification.trim()}"`,
              details: { completeness, justification: body.justification.trim() },
              actor: user,
              actorProjectRole: projectRole,
            });
          }
        }

        const docs = await tx
          .select()
          .from(sourceDocuments)
          .where(eq(sourceDocuments.productionId, productionId))
          .orderBy(desc(sourceDocuments.createdAt));

        const segments: PdfSegment[] = docs.flatMap((d) => d.segmentsJson);

        const existingVersions = await tx
          .select()
          .from(scriptVersions)
          .where(eq(scriptVersions.productionId, productionId))
          .orderBy(desc(scriptVersions.versionNumber));

        const nextVersionNumber = (existingVersions[0]?.versionNumber ?? 0) + 1;

        if (existingVersions.length > 0) {
          await tx
            .update(scriptVersions)
            .set({ approvalStatus: 'SUPERSEDED' })
            .where(eq(scriptVersions.productionId, productionId));
        }

        const scenes = await ai.generateMonthlyScript({
          projectName: project.name,
          clientName: project.clientName,
          referencePeriod: production.referencePeriod,
          periodicity: production.periodicity as Periodicity,
          segments,
          indicators: indicators.map((i) => ({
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
            sourceCitationLabel:
              i.sourceKind === 'SPREADSHEET'
                ? `Planilha · ${i.sourceSheetName ?? 'Indicadores'} · L${i.sourceRowNumber ?? i.sourcePage}`
                : i.sourceKind === 'QUARTERLY_CONSOLIDATION'
                  ? 'Consolidação Trimestral'
                  : undefined,
          })),
          analytics: analytics
            ? {
                completeness: analytics.completenessJson,
                comparisons: analytics.comparisonsJson,
                trends: analytics.trendsJson,
              }
            : undefined,
          completenessJustification:
            body.justification?.trim() ?? production.completenessJustification,
        });

        const totalDurationSec = scenes.reduce((acc, s) => acc + s.durationSec, 0);

        const [createdScript] = await tx
          .insert(scriptVersions)
          .values({
            projectId: project.id,
            productionId,
            versionNumber: nextVersionNumber,
            origin: 'AI_INITIAL',
            promptText: null,
            changeSummary: `Roteiro inicial v${nextVersionNumber} (${production.periodicity}) gerado em ${scenes.length} cenas com indicadores travados`,
            scenesJson: scenes,
            totalDurationSec,
            approvalStatus: 'PENDING',
            createdBy: user.userId,
          })
          .returning();

        await tx
          .update(productions)
          .set({
            status: 'SCRIPT_DRAFT',
            currentScriptVersionId: createdScript.id,
            updatedAt: new Date(),
          })
          .where(eq(productions.id, productionId));

        await recordHistory(tx, {
          projectId: project.id,
          productionId,
          actionType: 'SCRIPT_GENERATED',
          summary: `Roteiro v${nextVersionNumber} gerado em ${scenes.length} cenas (${totalDurationSec}s)`,
          details: { scriptVersionId: createdScript.id, versionNumber: nextVersionNumber },
          actor: user,
          actorProjectRole: projectRole,
        });

        return { scriptVersion: createdScript };
      });

      if ('error' in result) {
        if (result.error === 'NOT_FOUND') {
          return reply.status(404).send({ code: 'PRODUCTION_NOT_FOUND', message: 'Produção não encontrada.' });
        }
        if (result.error === 'SPREADSHEET_VALIDATION_FAILED') {
          return reply.status(422).send({
            code: 'SPREADSHEET_VALIDATION_FAILED',
            message: 'Não é possível gerar o roteiro: existem erros estruturais na planilha importada.',
            issues: result.issues,
          });
        }
        if (result.error === 'SPREADSHEET_WARNINGS_ACK_REQUIRED') {
          return reply.status(422).send({
            code: 'SPREADSHEET_WARNINGS_ACK_REQUIRED',
            message: 'A planilha contém avisos (ex.: valores calculados por fórmula). Confirme ciência antes de gerar.',
            warnings: result.warnings,
          });
        }
        if (result.error === 'INCOMPLETE_PERIOD_BLOCKED') {
          return reply.status(422).send({
            code: 'INCOMPLETE_PERIOD_BLOCKED',
            message: `Política do projeto bloqueia geração com período incompleto (${result.completeness.presentCount}/${result.completeness.expectedCount}). Faltam: ${result.completeness.missingLabels.join(', ')}.`,
            completeness: result.completeness,
          });
        }
        if (result.error === 'INCOMPLETE_PERIOD_DECISION_REQUIRED') {
          return reply.status(422).send({
            code: 'INCOMPLETE_PERIOD_DECISION_REQUIRED',
            message: `Período incompleto (${result.completeness.presentCount}/${result.completeness.expectedCount}). Faltam: ${result.completeness.missingLabels.join(', ')}. Escolha se deseja bloquear ou seguir com justificativa.`,
            completeness: result.completeness,
          });
        }
        return reply.status(422).send({
          code: 'VALIDATION_REQUIRED',
          message: 'Os dados de entrada precisam estar validados antes de gerar o roteiro.',
        });
      }

      const llmUnits = Math.max(
        1,
        Math.ceil(
          result.scriptVersion.scenesJson.reduce((acc, s) => acc + s.narrationText.length, 0) / 400,
        ),
      );
      await recordProjectCost({
        db,
        projectId: project.id,
        productionId,
        provider: 'AI_LLM',
        operation: `Geração de roteiro v${result.scriptVersion.versionNumber}`,
        units: llmUnits,
        userId: user.userId,
        metadata: { scriptVersionId: result.scriptVersion.id },
      });

      return reply.status(201).send(result);
    },
  );

  // RF-R05 / Assistente IA: Gerar 4 a 6 sugestões inteligentes de prompts contextualizadas ao relatório carregado
  app.get(
    '/api/projects/:projectId/productions/:productionId/prompt-suggestions',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const { project } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };

      const payload = await withProjectContext(db, project.id, async (tx) => {
        const [production] = await tx
          .select()
          .from(productions)
          .where(eq(productions.id, productionId))
          .limit(1);
        if (!production) return null;

        const docs = await tx
          .select()
          .from(sourceDocuments)
          .where(eq(sourceDocuments.productionId, productionId))
          .orderBy(desc(sourceDocuments.createdAt));
        const indicators = await tx
          .select()
          .from(extractedIndicators)
          .where(eq(extractedIndicators.productionId, productionId));
        const [analytics] = await tx
          .select()
          .from(productionAnalytics)
          .where(eq(productionAnalytics.productionId, productionId))
          .limit(1);

        return { production, docs, indicators, analytics };
      });

      if (!payload) {
        return reply.status(404).send({ code: 'PRODUCTION_NOT_FOUND', message: 'Produção não encontrada.' });
      }

      const suggestions = await ai.suggestScriptPrompts({
        projectName: project.name,
        clientName: project.clientName,
        referencePeriod: payload.production.referencePeriod,
        periodicity: payload.production.periodicity as Periodicity,
        segments: payload.docs.flatMap((d) => d.segmentsJson),
        indicators: payload.indicators.map((i) => ({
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
        })),
        analytics: payload.analytics
          ? {
              completeness: payload.analytics.completenessJson,
              comparisons: payload.analytics.comparisonsJson,
              trends: payload.analytics.trendsJson,
            }
          : undefined,
      });

      return reply.send({ suggestions });
    },
  );

  // RF-R05: Edição exclusivamente via prompt em linguagem natural (sem editor manual)
  app.post(
    '/api/projects/:projectId/productions/:productionId/prompt-edit',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };

      // Validação de permissão: apenas editores podem aplicar edição por prompt
      if (!canEditProduction(user, projectRole)) {
        return reply.status(403).send({ code: 'FORBIDDEN_PROMPT_EDIT', message: 'Sem permissão para editar roteiro.' });
      }

      const parsed = PromptEditSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }

      const result = await withProjectContext(db, project.id, async (tx) => {
        const [production] = await tx
          .select()
          .from(productions)
          .where(eq(productions.id, productionId))
          .limit(1);
        if (!production || !production.currentScriptVersionId) {
          return { error: 'SCRIPT_NOT_FOUND' as const };
        }

        const [currentScript] = await tx
          .select()
          .from(scriptVersions)
          .where(eq(scriptVersions.id, production.currentScriptVersionId))
          .limit(1);
        if (!currentScript) return { error: 'SCRIPT_NOT_FOUND' as const };

        const edited = await ai.editScriptByPrompt({
          projectName: project.name,
          currentScenes: currentScript.scenesJson,
          prompt: parsed.data.prompt,
          targetSceneNumber: parsed.data.targetSceneNumber,
        });

        await tx
          .update(scriptVersions)
          .set({ approvalStatus: 'SUPERSEDED' })
          .where(eq(scriptVersions.id, currentScript.id));

        const nextVersionNumber = currentScript.versionNumber + 1;
        const totalDurationSec = edited.scenes.reduce((acc, s) => acc + s.durationSec, 0);

        const [newVersion] = await tx
          .insert(scriptVersions)
          .values({
            projectId: project.id,
            productionId,
            versionNumber: nextVersionNumber,
            origin: 'PROMPT_EDIT',
            promptText: parsed.data.prompt.trim(),
            changeSummary: edited.changeSummary,
            scenesJson: edited.scenes,
            totalDurationSec,
            approvalStatus: 'PENDING',
            createdBy: user.userId,
          })
          .returning();

        await tx
          .update(productions)
          .set({
            status: 'SCRIPT_DRAFT',
            currentScriptVersionId: newVersion.id,
            currentRenderJobId: null,
            updatedAt: new Date(),
          })
          .where(eq(productions.id, productionId));

        await recordHistory(tx, {
          projectId: project.id,
          productionId,
          actionType: 'SCRIPT_PROMPT_EDITED',
          summary: `Roteiro atualizado para v${nextVersionNumber} via prompt`,
          details: {
            previousVersionId: currentScript.id,
            newVersionId: newVersion.id,
            versionNumber: nextVersionNumber,
            prompt: parsed.data.prompt.trim(),
            targetSceneNumber: parsed.data.targetSceneNumber ?? null,
            changeSummary: edited.changeSummary,
          },
          actor: user,
          actorProjectRole: projectRole,
        });

        return { scriptVersion: newVersion };
      });

      if ('error' in result) {
        return reply.status(404).send({
          code: 'SCRIPT_NOT_FOUND',
          message: 'Gere o roteiro inicial antes de aplicar edição por prompt.',
        });
      }

      const editUnits = Math.max(1, Math.ceil(parsed.data.prompt.length / 250));
      await recordProjectCost({
        db,
        projectId: project.id,
        productionId,
        provider: 'AI_LLM',
        operation: `Edição por prompt v${result.scriptVersion.versionNumber}`,
        units: editUnits,
        userId: user.userId,
        metadata: { scriptVersionId: result.scriptVersion.id },
      });

      return reply.status(201).send(result);
    },
  );

  // RF-R04 / RF-V02: Edição direta de cenas e duração preservando indicadores travados
  app.put(
    '/api/projects/:projectId/productions/:productionId/scripts/manual-edit',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };

      // Validação de permissão: apenas editores podem editar cenas manualmente
      if (!canEditProduction(user, projectRole)) {
        return reply.status(403).send({ code: 'FORBIDDEN_MANUAL_EDIT', message: 'Sem permissão para editar cenas do roteiro.' });
      }

      const parsed = ManualScriptEditSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }

      const result = await withProjectContext(db, project.id, async (tx) => {
        const [production] = await tx
          .select()
          .from(productions)
          .where(eq(productions.id, productionId))
          .limit(1);
        if (!production || !production.currentScriptVersionId) {
          return { error: 'SCRIPT_NOT_FOUND' as const };
        }

        const [currentScript] = await tx
          .select()
          .from(scriptVersions)
          .where(eq(scriptVersions.id, production.currentScriptVersionId))
          .limit(1);
        if (!currentScript) return { error: 'SCRIPT_NOT_FOUND' as const };

        // Preserva indicadores travados e citações de fonte originais ao reordenar/editar cenas
        const normalizedScenes = parsed.data.scenes.map((scene, idx) => {
          const orig =
            currentScript.scenesJson.find((s) => s.sceneNumber === scene.sceneNumber) ??
            currentScript.scenesJson[idx];
          return {
            ...scene,
            sceneNumber: idx + 1,
            lockedIndicators: orig ? orig.lockedIndicators : scene.lockedIndicators,
            sourceCitation: orig ? orig.sourceCitation : scene.sourceCitation,
          };
        });

        await tx
          .update(scriptVersions)
          .set({ approvalStatus: 'SUPERSEDED' })
          .where(eq(scriptVersions.id, currentScript.id));

        const nextVersionNumber = currentScript.versionNumber + 1;
        const totalDurationSec = Math.round(
          normalizedScenes.reduce((acc, s) => acc + s.durationSec, 0),
        );
        const summary =
          parsed.data.changeSummary?.trim() ||
          `Edição direta de cenas (${normalizedScenes.length} cenas · ${totalDurationSec}s)`;

        const [newVersion] = await tx
          .insert(scriptVersions)
          .values({
            projectId: project.id,
            productionId,
            versionNumber: nextVersionNumber,
            origin: 'MANUAL_EDIT',
            promptText: null,
            changeSummary: summary,
            scenesJson: normalizedScenes,
            totalDurationSec,
            approvalStatus: 'PENDING',
            createdBy: user.userId,
          })
          .returning();

        await tx
          .update(productions)
          .set({
            status: 'SCRIPT_DRAFT',
            currentScriptVersionId: newVersion.id,
            currentRenderJobId: null,
            ...(parsed.data.speechRate !== undefined
              ? { speechRate: clampSpeechRate(parsed.data.speechRate) }
              : {}),
            updatedAt: new Date(),
          })
          .where(eq(productions.id, productionId));

        await recordHistory(tx, {
          projectId: project.id,
          productionId,
          actionType: 'SCRIPT_MANUAL_EDITED',
          summary: `Roteiro atualizado para v${nextVersionNumber} via edição direta (${normalizedScenes.length} cenas)`,
          details: {
            previousVersionId: currentScript.id,
            newVersionId: newVersion.id,
            versionNumber: nextVersionNumber,
            totalDurationSec,
          },
          actor: user,
          actorProjectRole: projectRole,
        });

        return { scriptVersion: newVersion };
      });

      if ('error' in result) {
        return reply.status(404).send({
          code: 'SCRIPT_NOT_FOUND',
          message: 'Gere o roteiro inicial antes de editar cenas manualmente.',
        });
      }

      return reply.status(201).send(result);
    },
  );

  // Ajuste e persistência de velocidade da narração/cenas (0.75x .. 1.50x)
  app.patch(
    '/api/projects/:projectId/productions/:productionId/speech-rate',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };

      // Validação de permissão para ajuste da velocidade de narração
      if (!canEditProduction(user, projectRole)) {
        return reply.status(403).send({
          code: 'FORBIDDEN_SPEECH_RATE',
          message: 'Sem permissão para ajustar a velocidade desta produção.',
        });
      }

      const parsed = UpdateSpeechRateSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Velocidade inválida. Utilize valores entre 0.75x e 1.50x.',
          issues: parsed.error.issues,
        });
      }

      // Trava de segurança de faixa permitida para velocidade de fala (0.75x .. 1.50x)
      const rate = clampSpeechRate(parsed.data.speechRate);
      const sceneRates = parsed.data.sceneRates ?? {};

      const result = await withProjectContext(db, project.id, async (tx) => {
        const [production] = await tx
          .select()
          .from(productions)
          .where(eq(productions.id, productionId))
          .limit(1);
        if (!production) return { error: 'NOT_FOUND' as const };

        const [updatedProduction] = await tx
          .update(productions)
          .set({
            speechRate: rate,
            updatedAt: new Date(),
          })
          .where(eq(productions.id, productionId))
          .returning();

        let updatedScript: typeof scriptVersions.$inferSelect | null = null;
        if (production.currentScriptVersionId && Object.keys(sceneRates).length > 0) {
          const [curScript] = await tx
            .select()
            .from(scriptVersions)
            .where(eq(scriptVersions.id, production.currentScriptVersionId))
            .limit(1);
          if (curScript) {
            const nextScenes = curScript.scenesJson.map((scene) => {
              const key = String(scene.sceneNumber);
              if (!(key in sceneRates)) return scene;
              const overrideVal = sceneRates[key];
              return {
                ...scene,
                speechRate: overrideVal === null ? null : clampSpeechRate(overrideVal),
              };
            });
            const [savedScript] = await tx
              .update(scriptVersions)
              .set({ scenesJson: nextScenes })
              .where(eq(scriptVersions.id, curScript.id))
              .returning();
            updatedScript = savedScript;
          }
        }

        await recordHistory(tx, {
          projectId: project.id,
          productionId,
          actionType: 'SPEECH_RATE_UPDATED',
          summary: `Velocidade ajustada para ${rate.toFixed(2)}x por ${user.name}`,
          details: {
            speechRate: rate,
            sceneRates,
          },
          actor: user,
          actorProjectRole: projectRole,
        });

        return {
          speechRate: rate,
          production: updatedProduction,
          scriptVersion: updatedScript,
        };
      });

      if ('error' in result) {
        return reply.status(404).send({
          code: 'PRODUCTION_NOT_FOUND',
          message: 'Produção não encontrada.',
        });
      }

      return reply.send(result);
    },
  );

  // RF-V06: Comparação cena a cena entre duas versões do roteiro/vídeo
  app.get(
    '/api/projects/:projectId/productions/:productionId/scripts/compare',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const { project } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };
      const query = (request.query || {}) as { from?: string; to?: string };

      const versions = await withProjectContext(db, project.id, (tx) =>
        tx
          .select()
          .from(scriptVersions)
          .where(eq(scriptVersions.productionId, productionId))
          .orderBy(desc(scriptVersions.versionNumber)),
      );

      if (versions.length < 2) {
        return reply.status(400).send({
          code: 'INSUFFICIENT_VERSIONS',
          message: 'É necessário ter ao menos duas versões de roteiro para comparar.',
        });
      }

      const fromNum = query.from ? Number(query.from) : versions[1].versionNumber;
      const toNum = query.to ? Number(query.to) : versions[0].versionNumber;

      const fromVer = versions.find((v) => v.versionNumber === fromNum);
      const toVer = versions.find((v) => v.versionNumber === toNum);

      if (!fromVer || !toVer) {
        return reply.status(404).send({
          code: 'VERSION_NOT_FOUND',
          message: 'Uma ou mais versões solicitadas para comparação não existem nesta produção.',
        });
      }

      const comparison = compareScriptVersions({
        fromVersionNumber: fromVer.versionNumber,
        toVersionNumber: toVer.versionNumber,
        fromScenes: fromVer.scenesJson,
        toScenes: toVer.scenesJson,
      });

      return reply.send({ comparison });
    },
  );

  // RF-V03: Aprovação do roteiro antes da renderização
  app.post(
    '/api/projects/:projectId/productions/:productionId/approve-script',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };

      // Validação de permissão: apenas Aprovador ou Administrador do Projeto podem aprovar o roteiro
      if (!canApproveScript(user, projectRole)) {
        return reply.status(403).send({
          code: 'FORBIDDEN_APPROVE_SCRIPT',
          message: 'Apenas Aprovador ou Administrador do Projeto podem aprovar o roteiro (RF-V03).',
        });
      }

      const result = await withProjectContext(db, project.id, async (tx) => {
        const [production] = await tx
          .select()
          .from(productions)
          .where(eq(productions.id, productionId))
          .limit(1);
        if (!production || !production.currentScriptVersionId) {
          return { error: 'SCRIPT_NOT_FOUND' as const };
        }

        const [approvedScript] = await tx
          .update(scriptVersions)
          .set({
            approvalStatus: 'APPROVED',
            approvedBy: user.userId,
            approvedAt: new Date(),
          })
          .where(eq(scriptVersions.id, production.currentScriptVersionId))
          .returning();

        const [approval] = await tx
          .insert(approvals)
          .values({
            projectId: project.id,
            productionId,
            stage: 'SCRIPT',
            scriptVersionId: approvedScript.id,
            decision: 'APPROVED',
            checklistJson: { scriptReviewed: true, lockedIndicatorsIntact: true },
            decidedBy: user.userId,
          })
          .returning();

        await tx
          .update(productions)
          .set({ status: 'SCRIPT_APPROVED', updatedAt: new Date() })
          .where(eq(productions.id, productionId));

        await recordHistory(tx, {
          projectId: project.id,
          productionId,
          actionType: 'SCRIPT_APPROVED',
          summary: `Roteiro v${approvedScript.versionNumber} aprovado para renderização`,
          details: { scriptVersionId: approvedScript.id, approvalId: approval.id },
          actor: user,
          actorProjectRole: projectRole,
        });

        return { scriptVersion: approvedScript, approval };
      });

      if ('error' in result) {
        return reply.status(404).send({ code: 'SCRIPT_NOT_FOUND', message: 'Nenhum roteiro disponível para aprovação.' });
      }

      return reply.send(result);
    },
  );

  // Limpar / apagar o roteiro inteiro da produção para reiniciar a geração
  app.delete(
    '/api/projects/:projectId/productions/:productionId/scripts',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };

      // Validação de permissão para limpar o histórico de roteiros da produção
      if (!canEditProduction(user, projectRole)) {
        return reply.status(403).send({
          code: 'FORBIDDEN_CLEAR_SCRIPT',
          message: 'Sem permissão para limpar roteiro.',
        });
      }

      const cleared = await withProjectContext(db, project.id, async (tx) => {
        const [production] = await tx
          .select()
          .from(productions)
          .where(eq(productions.id, productionId))
          .limit(1);
        if (!production) return null;

        await tx
          .update(productions)
          .set({
            currentScriptVersionId: null,
            currentRenderJobId: null,
            status: 'VALIDATED',
            updatedAt: new Date(),
          })
          .where(eq(productions.id, productionId));

        await tx.delete(scriptVersions).where(eq(scriptVersions.productionId, productionId));

        await recordHistory(tx, {
          projectId: project.id,
          productionId,
          actionType: 'SCRIPT_CLEARED',
          summary: `Roteiro limpo por ${user.name} para nova geração`,
          details: {},
          actor: user,
          actorProjectRole: projectRole,
        });

        return { cleared: true };
      });

      if (!cleared) {
        return reply.status(404).send({ code: 'PRODUCTION_NOT_FOUND', message: 'Produção não encontrada.' });
      }

      return reply.send(cleared);
    },
  );
}
