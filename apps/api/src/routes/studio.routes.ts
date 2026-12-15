/**
 * Rotas do estúdio de áudio, renderização, pré-visualização de mídia, legendas sincronizadas e fila global.
 *
 * Regras de negócio e travas obrigatórias:
 * - Pré-visualização de voz PT-BR e renderização aplicam controle de faixa de velocidade `speechRate` via `clampSpeechRate` (0.75x .. 1.50x).
 * - Enfileiramento de renderização (`POST .../render`) exige `canEditProduction`, roteiro com aprovação humana `APPROVED` (RF-V03),
 *   co-branding duplo (`assertDualBranding`) e bloqueio de avatar cartoon em projetos de clientes (`assertAvatarAllowedForProject`).
 * - Descarte de renderização (`DELETE .../render-jobs/:renderJobId`) exige `canDeleteProduction` e preserva roteiro/dados.
 * - Streaming de pré-visualização (`preview-video`) suporta HTTP Range (`206 Partial Content`) e legendas (`captions.vtt`) calculam offsets reais.
 * - Painel global da fila (`GET /api/render-queue`) consulta apenas projetos autorizados ao usuário sob isolamento RLS (`withProjectContext`).
 */
import { desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  assertAvatarAllowedForProject,
  assertDualBranding,
  canDeleteProduction,
  canEditProduction,
  clampSpeechRate,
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

/**
 * Registra as rotas do estúdio: preview de voz, enfileiramento e descarte de renderização, streaming, legendas e fila global.
 */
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
      const body = (request.body || {}) as { voiceId?: string; text?: string; speed?: number };
      const voiceId = body.voiceId || 'EXAVITQu4vr4xnSDxMaL';
      // Normaliza a velocidade dentro da faixa permitida (0.75x .. 1.50x)
      const speed = clampSpeechRate(body.speed);
      const text =
        body.text ||
        'Olá. Este é o resumo executivo mensal validado pela Lagos Data Intelligence.';

      const result = await deps.tts.synthesizeScene({
        text,
        voiceId,
        durationHintSec: 4,
        speed,
      });

      return reply
        .header('Content-Type', result.contentType)
        .header('X-TTS-Provider', result.providerName)
        .header('X-TTS-Speed', speed.toFixed(2))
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

      // Validação de permissão: perfil somente leitura não pode enfileirar renderização
      if (!canEditProduction(user, projectRole)) {
        return reply.status(403).send({ code: 'FORBIDDEN_RENDER', message: 'Sem permissão para solicitar renderização.' });
      }

      const parsed = EnqueueRenderSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }

      // Trava obrigatória: impede avatar cartoon/anime fora de projetos internos antes mesmo da transação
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
        // Trava obrigatória de aprovação humana: roteiro precisa estar APPROVED antes de renderizar
        if (!script || script.approvalStatus !== 'APPROVED') {
          return { error: 'SCRIPT_APPROVAL_REQUIRED' as const };
        }

        const [cfg] = await tx
          .select()
          .from(projectConfigs)
          .where(eq(projectConfigs.projectId, project.id))
          .limit(1);
        // Travas obrigatórias de domínio: co-branding duplo e política de avatar do projeto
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

        // Aplica controle de velocidade efetiva (body -> produção -> padrão 1.0x)
        const effectiveSpeechRate = clampSpeechRate(
          parsed.data.speechRate ?? production.speechRate ?? 1.0,
        );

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
            speechRate: effectiveSpeechRate,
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
            speechRate: effectiveSpeechRate,
            avatarMode: parsed.data.avatarMode,
            currentRenderJobId: job.id,
            updatedAt: new Date(),
          })
          .where(eq(productions.id, productionId));

        await recordHistory(tx, {
          projectId: project.id,
          productionId,
          actionType: 'RENDER_QUEUED',
          summary: `Renderização ${parsed.data.outputFormat} v${script.versionNumber} enfileirada (${parsed.data.visualStyle} · ${effectiveSpeechRate.toFixed(2)}x · avatar ${parsed.data.avatarMode})`,
          details: {
            renderJobId: job.id,
            voiceId: parsed.data.voiceId,
            visualStyle: parsed.data.visualStyle,
            outputFormat: parsed.data.outputFormat,
            speechRate: effectiveSpeechRate,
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

      const total = buf.length;
      const rangeHeader = request.headers.range;
      if (rangeHeader && typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
        const [rawStart, rawEnd] = rangeHeader.replace('bytes=', '').split('-');
        const start = rawStart ? Number.parseInt(rawStart, 10) : 0;
        const end = rawEnd ? Math.min(total - 1, Number.parseInt(rawEnd, 10)) : total - 1;
        if (!Number.isNaN(start) && !Number.isNaN(end) && start >= 0 && end >= start && start < total) {
          const chunk = buf.subarray(start, end + 1);
          return reply
            .status(206)
            .header('Content-Type', contentType)
            .header('Content-Range', `bytes ${start}-${end}/${total}`)
            .header('Accept-Ranges', 'bytes')
            .header('Content-Length', chunk.length)
            .send(chunk);
        }
      }

      return reply
        .header('Content-Type', contentType)
        .header('Content-Length', total)
        .header('Accept-Ranges', 'bytes')
        .send(buf);
    },
  );

  // Sincronização de Legendas (.vtt / .srt) calculadas exatamente pelos offsets reais da narração de cada cena
  app.get(
    '/api/projects/:projectId/productions/:productionId/captions.vtt',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const { project } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };
      const query = (request.query || {}) as { format?: string };
      const isSrt = query.format?.toLowerCase() === 'srt';

      const data = await withProjectContext(db, project.id, async (tx) => {
        const [prod] = await tx
          .select()
          .from(productions)
          .where(eq(productions.id, productionId))
          .limit(1);
        if (!prod) return null;

        const [rj] = prod.currentRenderJobId
          ? await tx
              .select()
              .from(renderJobs)
              .where(eq(renderJobs.id, prod.currentRenderJobId))
              .limit(1)
          : [];
        const [sv] = prod.currentScriptVersionId
          ? await tx
              .select()
              .from(scriptVersions)
              .where(eq(scriptVersions.id, prod.currentScriptVersionId))
              .limit(1)
          : [];
        return { prod, rj: rj ?? null, sv: sv ?? null };
      });

      if (!data) {
        return reply.status(404).send({ code: 'PRODUCTION_NOT_FOUND', message: 'Produção não encontrada.' });
      }

      const formatTs = (totalSec: number, srt = false) => {
        const ms = Math.max(0, Math.round(totalSec * 1000));
        const h = Math.floor(ms / 3_600_000);
        const m = Math.floor((ms % 3_600_000) / 60_000);
        const s = Math.floor((ms % 60_000) / 1000);
        const rem = ms % 1000;
        const sep = srt ? ',' : '.';
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${sep}${String(rem).padStart(3, '0')}`;
      };

      const tracks = (data.rj?.audioTracksJson ?? []) as Array<{
        sceneNumber: number;
        durationSec: number;
        sceneDurationSec?: number;
        wordTimestamps?: Array<{ word: string; startSec: number; endSec: number }>;
      }>;
      const scenes = data.sv?.scenesJson ?? [];

      const cues: Array<{ start: number; end: number; text: string }> = [];
      let cursorSec = 0;

      for (const scene of scenes) {
        const track = tracks.find((t) => t.sceneNumber === scene.sceneNumber);
        const sceneDuration = Math.max(
          1,
          Number((track?.sceneDurationSec ?? (track ? track.durationSec + 0.4 : scene.durationSec)).toFixed(2)),
        );
        const words =
          track?.wordTimestamps && track.wordTimestamps.length > 0
            ? track.wordTimestamps
            : scene.narrationText
                .split(/\s+/)
                .filter(Boolean)
                .map((w, idx, arr) => {
                  const per = Math.max(0.2, (sceneDuration - 0.4) / Math.max(1, arr.length));
                  return { word: w, startSec: idx * per, endSec: (idx + 1) * per };
                });

        const chunkSize = 10;
        for (let i = 0; i < words.length; i += chunkSize) {
          const chunk = words.slice(i, i + chunkSize);
          const relStart = chunk[0].startSec;
          const relEnd = Math.min(sceneDuration, chunk[chunk.length - 1].endSec + 0.15);
          cues.push({
            start: cursorSec + relStart,
            end: Math.max(cursorSec + relStart + 0.3, cursorSec + relEnd),
            text: chunk.map((c) => c.word).join(' '),
          });
        }

        cursorSec += sceneDuration;
      }

      const body = isSrt
        ? cues
            .map(
              (c, idx) =>
                `${idx + 1}\n${formatTs(c.start, true)} --> ${formatTs(c.end, true)}\n${c.text}\n`,
            )
            .join('\n')
        : `WEBVTT\n\n${cues
            .map((c) => `${formatTs(c.start)} --> ${formatTs(c.end)}\n${c.text}\n`)
            .join('\n')}`;

      return reply
        .header('Content-Type', isSrt ? 'application/x-subrip; charset=utf-8' : 'text/vtt; charset=utf-8')
        .send(body);
    },
  );

  // Descartar apenas o vídeo renderizado (mantendo o roteiro e os dados para gerar nova versão)
  app.delete(
    '/api/projects/:projectId/productions/:productionId/render-jobs/:renderJobId',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { productionId, renderJobId } = request.params as {
        productionId: string;
        renderJobId: string;
      };

      // Validação de permissão para descartar mídia renderizada
      if (!canDeleteProduction(user, projectRole)) {
        return reply.status(403).send({
          code: 'FORBIDDEN_DISCARD_RENDER',
          message: 'Sem permissão para descartar vídeo renderizado.',
        });
      }

      const job = await withProjectContext(db, project.id, async (tx) => {
        const [rj] = await tx
          .select()
          .from(renderJobs)
          .where(eq(renderJobs.id, renderJobId))
          .limit(1);
        if (!rj || rj.productionId !== productionId) return null;
        return rj;
      });

      if (!job) {
        return reply.status(404).send({ code: 'RENDER_JOB_NOT_FOUND', message: 'Renderização não encontrada.' });
      }

      let removedCount = 0;
      if (job.outputVideoStorageKey) {
        try {
          if (await deps.storage.deleteObject(project.id, job.outputVideoStorageKey)) removedCount += 1;
        } catch {
          // ignora caso já tenha sido removido
        }
      }
      for (const track of job.audioTracksJson ?? []) {
        if (track.storageKey) {
          try {
            if (await deps.storage.deleteObject(project.id, track.storageKey)) removedCount += 1;
          } catch {
            // ignora
          }
        }
      }

      await withProjectContext(db, project.id, async (tx) => {
        await tx
          .update(productions)
          .set({
            currentRenderJobId: null,
            status: 'SCRIPT_APPROVED',
            updatedAt: new Date(),
          })
          .where(eq(productions.id, productionId));

        await tx.delete(renderJobs).where(eq(renderJobs.id, renderJobId));

        await recordHistory(tx, {
          projectId: project.id,
          productionId,
          actionType: 'RENDER_DISCARDED',
          summary: `Vídeo renderizado (${renderJobId.slice(0, 8)}) descartado por ${user.name} (${removedCount} arquivo(s) removidos)`,
          details: { renderJobId, removedCount },
          actor: user,
          actorProjectRole: projectRole,
        });
      });

      return reply.send({ discarded: true, renderJobId, removedCount });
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
