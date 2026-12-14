import { desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  assertAvatarAllowedForProject,
  assertDualBranding,
  canEditProduction,
  EnqueueRenderSchema,
  isGlobalAdmin,
} from '@lagos/shared';
import type { DatabaseClient } from '../db/client.js';
import { withProjectContext } from '../db/rls.js';
import {
  productions,
  projectConfigs,
  projectMemberships,
  projects,
  renderJobs,
  scriptVersions,
} from '../db/schema.js';
import { buildRequireAuth } from '../middleware/auth.js';
import { buildRequireProjectAccess } from '../middleware/project-access.js';
import type { StorageProvider } from '../providers/storage.provider.js';
import type { TtsProvider } from '../providers/tts.provider.js';
import { recordHistory } from '../services/history.service.js';
import type { RenderQueueService } from '../services/render-queue.service.js';

export function registerStudioRoutes(
  app: FastifyInstance,
  db: DatabaseClient,
  jwtSecret: string,
  deps: {
    storage: StorageProvider;
    tts: TtsProvider;
    renderQueue: RenderQueueService;
  },
) {
  const requireAuth = buildRequireAuth(jwtSecret);
  const requireProjectAccess = buildRequireProjectAccess(db);

  // RF-P03: Pré-visualização rápida de áudio ElevenLabs para uma frase/voz PT-BR
  app.post(
    '/api/projects/:projectId/voice-preview',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const body = (request.body || {}) as { voiceId?: string; text?: string };
      const voiceId = body.voiceId || 'EXAVITQu4vr4xnSDxMaL';
      const text =
        body.text ||
        'Olá. Este é o resumo executivo mensal validado pela Lagos Data Intelligence.';

      const result = await deps.tts.synthesizeScene({
        text,
        voiceId,
        durationHintSec: 4,
      });

      return reply
        .header('Content-Type', result.contentType)
        .send(result.audioBuffer);
    },
  );

  // RF-P07 / RF-V03: Enfileirar renderização (exige roteiro APPROVED e valida avatar/co-branding)
  app.post(
    '/api/projects/:projectId/productions/:productionId/render',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };

      if (!canEditProduction(user, projectRole)) {
        return reply.status(403).send({ code: 'FORBIDDEN_RENDER', message: 'Sem permissão para solicitar renderização.' });
      }

      const parsed = EnqueueRenderSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }

      if (parsed.data.avatarMode === 'CARTOON_ANIME' && !project.isInternal) {
        assertAvatarAllowedForProject({
          isInternalProject: project.isInternal,
          avatarMode: parsed.data.avatarMode,
        });
      }

      const enqueueResult = await withProjectContext(db, project.id, async (tx) => {
        const [production] = await tx
          .select()
          .from(productions)
          .where(eq(productions.id, productionId))
          .limit(1);
        if (!production || !production.currentScriptVersionId) {
          return { error: 'NOT_FOUND' as const };
        }

        const [script] = await tx
          .select()
          .from(scriptVersions)
          .where(eq(scriptVersions.id, production.currentScriptVersionId))
          .limit(1);
        if (!script || script.approvalStatus !== 'APPROVED') {
          return { error: 'SCRIPT_APPROVAL_REQUIRED' as const };
        }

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

        if (!(cfg.allowedFormats ?? ['VIDEO']).includes(parsed.data.outputFormat)) {
          return { error: 'FORMAT_NOT_ALLOWED' as const };
        }
        if (!cfg.allowedStyles.includes(parsed.data.visualStyle)) {
          return { error: 'STYLE_NOT_ALLOWED' as const };
        }

        const [job] = await tx
          .insert(renderJobs)
          .values({
            projectId: project.id,
            productionId,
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
            stageMessage: 'Job adicionado à fila de produção',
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
          .where(eq(productions.id, productionId));

        await recordHistory(tx, {
          projectId: project.id,
          productionId,
          actionType: 'RENDER_QUEUED',
          summary: `Renderização ${parsed.data.outputFormat} v${script.versionNumber} enfileirada (${parsed.data.visualStyle} · avatar ${parsed.data.avatarMode})`,
          details: {
            renderJobId: job.id,
            voiceId: parsed.data.voiceId,
            visualStyle: parsed.data.visualStyle,
            outputFormat: parsed.data.outputFormat,
            avatarMode: parsed.data.avatarMode,
          },
          actor: user,
          actorProjectRole: projectRole,
        });

        return { renderJob: job };
      });

      if ('error' in enqueueResult) {
        if (enqueueResult.error === 'NOT_FOUND') {
          return reply.status(404).send({ code: 'PRODUCTION_NOT_FOUND', message: 'Produção não encontrada.' });
        }
        if (enqueueResult.error === 'FORMAT_NOT_ALLOWED') {
          return reply.status(400).send({
            code: 'FORMAT_NOT_ALLOWED',
            message: 'Formato de saída não permitido neste projeto (RF-F03).',
          });
        }
        if (enqueueResult.error === 'STYLE_NOT_ALLOWED') {
          return reply.status(400).send({
            code: 'STYLE_NOT_ALLOWED',
            message: 'Estilo visual não permitido neste projeto (RF-F03).',
          });
        }
        return reply.status(422).send({
          code: 'SCRIPT_APPROVAL_REQUIRED',
          message: 'Aprove o roteiro atual antes de enviar para a fila de renderização (RF-V03).',
        });
      }

      deps.renderQueue.enqueue({
        renderJobId: enqueueResult.renderJob.id,
        projectId: project.id,
        actor: user,
        actorRole: projectRole,
      });

      return reply.status(202).send(enqueueResult);
    },
  );

  // Consultar fila de renderização da produção
  app.get(
    '/api/projects/:projectId/productions/:productionId/render-jobs',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const { project } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };

      const jobs = await withProjectContext(db, project.id, (tx) =>
        tx
          .select()
          .from(renderJobs)
          .where(eq(renderJobs.productionId, productionId))
          .orderBy(desc(renderJobs.createdAt)),
      );

      return reply.send({ renderJobs: jobs });
    },
  );

  // RF-V01: Obter URL assinada ou stream do vídeo MP4 renderizado para pré-visualização
  app.get(
    '/api/projects/:projectId/productions/:productionId/preview-video',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const { project } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };

      const job = await withProjectContext(db, project.id, async (tx) => {
        const [prod] = await tx
          .select()
          .from(productions)
          .where(eq(productions.id, productionId))
          .limit(1);
        if (!prod || !prod.currentRenderJobId) return null;
        const [rj] = await tx
          .select()
          .from(renderJobs)
          .where(eq(renderJobs.id, prod.currentRenderJobId))
          .limit(1);
        return rj ?? null;
      });

      if (!job || job.status !== 'COMPLETED' || !job.outputVideoStorageKey) {
        return reply.status(404).send({ code: 'VIDEO_NOT_READY', message: 'Vídeo ainda não foi renderizado.' });
      }

      const buf = await deps.storage.getObjectBuffer(project.id, job.outputVideoStorageKey);
      const keyLower = job.outputVideoStorageKey.toLowerCase();
      const contentType = keyLower.endsWith('.svg')
        ? 'image/svg+xml'
        : keyLower.endsWith('.json')
          ? 'application/json'
          : keyLower.endsWith('.wav')
            ? 'audio/wav'
            : 'video/mp4';

      return reply
        .header('Content-Type', contentType)
        .header('Content-Length', buf.length)
        .header('Accept-Ranges', 'bytes')
        .send(buf);
    },
  );

  // RF-O05: Painel global da fila de produção nos contextos autorizados ao usuário
  app.get('/api/render-queue', { preHandler: requireAuth }, async (request, reply) => {
    const user = request.authUser!;
    const query = (request.query || {}) as { limit?: string };
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 50));

    const accessibleProjects = isGlobalAdmin(user)
      ? await db.select().from(projects)
      : (
          await db
            .select({ project: projects })
            .from(projectMemberships)
            .innerJoin(projects, eq(projectMemberships.projectId, projects.id))
            .where(eq(projectMemberships.userId, user.userId))
        ).map((r) => r.project);

    const allJobs = (
      await Promise.all(
        accessibleProjects.map((proj) =>
          withProjectContext(db, proj.id, async (tx) => {
            const jobs = await tx
              .select()
              .from(renderJobs)
              .orderBy(desc(renderJobs.createdAt))
              .limit(20);
            if (jobs.length === 0) return [];
            const prods = await tx.select().from(productions);
            const prodMap = new Map(prods.map((p) => [p.id, p]));
            return jobs.map((j) => {
              const prod = prodMap.get(j.productionId);
              return {
                ...j,
                projectName: proj.name,
                projectSlug: proj.slug,
                productionTitle: prod?.title ?? 'Produção',
                referencePeriod: prod?.referencePeriod ?? '',
              };
            });
          }),
        ),
      )
    )
      .flat()
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limit);

    return reply.send({ renderJobs: allJobs });
  });
}
