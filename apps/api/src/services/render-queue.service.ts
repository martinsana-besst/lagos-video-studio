/**
 * Serviço de fila e orquestração de renderização audiovisual da plataforma Lagos.
 * Coordena síntese de áudio TTS (ElevenLabs) com controle de `speechRate`, geração opcional
 * de avatar (HeyGen), renderização de vídeo via Remotion + mixagem FFmpeg, geração de peças
 * estáticas/carrossel (SVG/JSON) e faixa contínua de áudio WAV com co-branding obrigatório.
 */
import { eq } from 'drizzle-orm';
import {
  assertDualBranding,
  clampSpeechRate,
  DEFAULT_LAGOS_BRAND,
  type AspectRatio,
  type AuthUserContext,
  type AvatarMode,
  type AvatarPlacement,
  type LightPresenceMode,
  type OutputFormat,
  type Periodicity,
  type ProjectRole,
  type RenderVersion,
  type VisualStyle,
} from '@lagos/shared';
import { getAspectDimensions } from '@lagos/video-engine';
import type { DatabaseClient } from '../db/client.js';
import { withProjectContext } from '../db/rls.js';
import {
  productions,
  projectConfigs,
  projects,
  renderJobs,
  scriptVersions,
} from '../db/schema.js';
import type { HeyGenProvider } from '../providers/heygen.provider.js';
import type { StorageProvider } from '../providers/storage.provider.js';
import type { TtsProvider } from '../providers/tts.provider.js';
import type { VideoRendererProvider } from '../providers/renderer.provider.js';
import { recordProjectCost } from './cost-tracker.service.js';
import { recordHistory } from './history.service.js';

/**
 * Fila sequencial em memória para execução de jobs de renderização multi-formato com atualização
 * de progresso em tempo real e registro de custos FinOps e auditoria.
 */
export class RenderQueueService {
  private queue: Array<{
    renderJobId: string;
    projectId: string;
    actor: AuthUserContext;
    actorRole: ProjectRole | null;
  }> = [];
  private isProcessing = false;
  private activePromise: Promise<void> | null = null;

  constructor(
    private readonly db: DatabaseClient,
    private readonly storage: StorageProvider,
    private readonly tts: TtsProvider,
    private readonly renderer: VideoRendererProvider,
    private readonly heygen?: HeyGenProvider,
  ) {}

  /**
   * Enfileira um novo job de renderização e inicia o processamento caso a fila esteja ociosa.
   */
  enqueue(task: {
    renderJobId: string;
    projectId: string;
    actor: AuthUserContext;
    actorRole: ProjectRole | null;
  }): void {
    this.queue.push(task);
    if (!this.isProcessing) {
      this.activePromise = this.drainQueue();
    }
  }

  /**
   * Aguarda a conclusão de todos os jobs atualmente pendentes na fila.
   */
  async waitForIdle(): Promise<void> {
    if (this.activePromise) {
      await this.activePromise;
    }
  }

  /**
   * Drena a fila sequencialmente garantindo que apenas um job execute por vez nesta instância.
   */
  private async drainQueue(): Promise<void> {
    this.isProcessing = true;
    try {
      while (this.queue.length > 0) {
        const next = this.queue.shift()!;
        await this.processJob(next);
      }
    } finally {
      this.isProcessing = false;
      this.activePromise = null;
    }
  }

  /**
   * Atualiza parcialmente o status, progresso ou mensagem de etapa do job no banco de dados.
   */
  private async updateJobProgress(
    projectId: string,
    renderJobId: string,
    patch: Partial<typeof renderJobs.$inferInsert>,
  ): Promise<void> {
    await withProjectContext(this.db, projectId, async (tx) => {
      await tx.update(renderJobs).set(patch).where(eq(renderJobs.id, renderJobId));
    });
  }

  /**
   * Executa o pipeline completo de um job: carrega contexto, valida co-branding, gera narração
   * cena a cena com speechRate, prepara avatar, renderiza o artefato final (Remotion/FFmpeg,
   * SVG, JSON ou WAV), contabiliza custos e marca a produção como pronta para revisão.
   */
  private async processJob(task: {
    renderJobId: string;
    projectId: string;
    actor: AuthUserContext;
    actorRole: ProjectRole | null;
  }): Promise<void> {
    const { projectId, renderJobId } = task;
    try {
      const context = await withProjectContext(this.db, projectId, async (tx) => {
        const [job] = await tx.select().from(renderJobs).where(eq(renderJobs.id, renderJobId));
        if (!job) throw new Error('RenderJob não encontrado');
        const [production] = await tx
          .select()
          .from(productions)
          .where(eq(productions.id, job.productionId));
        const [script] = await tx
          .select()
          .from(scriptVersions)
          .where(eq(scriptVersions.id, job.scriptVersionId));
        const [config] = await tx
          .select()
          .from(projectConfigs)
          .where(eq(projectConfigs.projectId, projectId));
        return { job, production, script, config };
      });

      const [project] = await this.db
        .select()
        .from(projects)
        .where(eq(projects.id, projectId));

      // Garante presença das regras obrigatórias de identidade dupla (Cliente + Lagos)
      assertDualBranding(context.config.brandKitJson);

      await withProjectContext(this.db, projectId, async (tx) => {
        await tx
          .update(productions)
          .set({ status: 'RENDERING', updatedAt: new Date() })
          .where(eq(productions.id, context.production.id));
        await tx
          .update(renderJobs)
          .set({
            status: 'GENERATING_AUDIO',
            progress: 12,
            stageMessage: 'Gerando narração PT-BR via ElevenLabs e sincronizando legendas',
            startedAt: new Date(),
          })
          .where(eq(renderJobs.id, renderJobId));
      });

      const outputFormat = (context.job.outputFormat ?? 'VIDEO') as OutputFormat;
      const aspectRatio = (context.job.aspectRatio ?? '16:9') as AspectRatio;
      const renderVersion = (context.job.renderVersion ?? 'VERSION_A_PPT_VOICE') as RenderVersion;
      const avatarMode = (context.job.avatarMode ?? 'NONE') as AvatarMode;
      const avatarPlacement = (context.job.avatarPlacement ?? 'INTRO_OUTRO_ONLY') as AvatarPlacement;
      const lightPresenceMode = (context.job.lightPresenceMode ?? 'AUDIO_WAVE') as LightPresenceMode;
      const scenes = context.script.scenesJson;
      const effectiveScenes = scenes.map((s) => ({ ...s }));
      // Aplica fallback seguro e limites válidos para a taxa de velocidade da fala (speechRate)
      const jobSpeechRate = clampSpeechRate(
        context.job.speechRate ?? context.production.speechRate ?? 1.0,
      );
      const audioTracks: Array<{
        sceneNumber: number;
        storageKey: string;
        durationSec: number;
        sceneDurationSec: number;
        durationInFrames: number;
        providerName: string;
        speechRate: number;
        wordTimestamps: Array<{ word: string; startSec: number; endSec: number }>;
      }> = [];
      const sceneAudioBuffers: Array<{
        sceneNumber: number;
        extension: 'mp3' | 'wav';
        buffer: Buffer;
        targetDurationSec: number;
      }> = [];

      // Para formatos com áudio, sintetiza cada cena ajustando a duração final à fala real
      let totalAudioChars = 0;
      if (outputFormat !== 'POST' && outputFormat !== 'CAROUSEL') {
        for (let i = 0; i < effectiveScenes.length; i++) {
          const scene = effectiveScenes[i];
          const sceneSpeed = clampSpeechRate(scene.speechRate ?? jobSpeechRate);
          totalAudioChars += scene.narrationText.length;
          const ttsResult = await this.tts.synthesizeScene({
            text: scene.narrationText,
            voiceId: context.job.voiceId,
            durationHintSec: scene.durationSec,
            speed: sceneSpeed,
            stability: context.config.voiceConfigJson.stability,
            similarityBoost: context.config.voiceConfigJson.similarityBoost,
            glossary: context.config.voiceConfigJson.glossary,
          });

          const audioDurationSec = Number(ttsResult.durationSec.toFixed(2));
          // Sincronia Audio-Driven exata: duração real da fala ajustada ao ritmo + margem de transição (+0.4s / 12 frames @ 30fps)
          const computedDurationSec = Math.max(2, Number((audioDurationSec + 0.4).toFixed(2)));
          const durationInFrames = Math.max(30, Math.round(computedDurationSec * 30));
          effectiveScenes[i] = {
            ...scene,
            durationSec: computedDurationSec,
            speechRate: sceneSpeed,
          };

          const stored = await this.storage.putObject({
            projectId,
            category: 'audio',
            productionId: context.production.id,
            filename: `${renderJobId}_scene_${scene.sceneNumber}.${ttsResult.extension}`,
            body: ttsResult.audioBuffer,
            contentType: ttsResult.contentType,
          });

          audioTracks.push({
            sceneNumber: scene.sceneNumber,
            storageKey: stored.key,
            durationSec: audioDurationSec,
            sceneDurationSec: computedDurationSec,
            durationInFrames,
            providerName: ttsResult.providerName,
            speechRate: sceneSpeed,
            wordTimestamps: ttsResult.wordTimestamps,
          });
          sceneAudioBuffers.push({
            sceneNumber: scene.sceneNumber,
            extension: ttsResult.extension,
            buffer: ttsResult.audioBuffer,
            targetDurationSec: computedDurationSec,
          });

          const pct = 12 + Math.round(((i + 1) / effectiveScenes.length) * 20);
          await this.updateJobProgress(projectId, renderJobId, {
            progress: pct,
            stageMessage: `Narração gerada (${i + 1}/${effectiveScenes.length} cenas · ${ttsResult.providerName})`,
          });
        }
      }

      if (totalAudioChars > 0) {
        await recordProjectCost({
          db: this.db,
          projectId,
          productionId: context.production.id,
          provider: 'ELEVENLABS',
          operation: `TTS (${scenes.length} cenas)`,
          units: totalAudioChars,
          userId: task.actor.userId,
          metadata: { renderJobId, voiceId: context.job.voiceId },
        });
      }

      // Prepara faixa opcional de apresentador virtual via HeyGen e contabiliza segundos consumidos
      let heygenVideoUrl: string | null = null;
      if (avatarMode !== 'NONE' && this.heygen) {
        const hgRes = await this.heygen.preparePresenterTrack({
          avatarMode,
          heygenAvatarId: context.job.heygenAvatarId,
          narrationSummary: scenes.map((s) => s.narrationText).join(' '),
          durationSec: context.script.totalDurationSec,
        });
        heygenVideoUrl = hgRes.videoUrl ?? null;
        if (avatarMode === 'HEYGEN_REALISTIC') {
          await recordProjectCost({
            db: this.db,
            projectId,
            productionId: context.production.id,
            provider: 'HEYGEN',
            operation: `Avatar HeyGen (${hgRes.avatarIdUsed ?? 'default'})`,
            units: hgRes.estimatedUnitsSec,
            userId: task.actor.userId,
            metadata: { renderJobId, status: hgRes.status },
          });
        }
      }

      const coBrandingManifest = {
        coBrandingEnforced: true,
        dualBrandingApplied: true,
        clientLogoText: context.config.brandKitJson.clientLogoText,
        clientName: project.clientName,
        lagosBrandName: DEFAULT_LAGOS_BRAND.brandName,
        footerText: context.config.brandKitJson.footerText,
        visualStyle: context.job.visualStyle,
        outputFormat,
        aspectRatio,
        renderVersion,
        avatarMode,
        avatarPlacement,
        lightPresenceMode,
      };

      const dynamicDurationSum = effectiveScenes.reduce((acc, s) => acc + s.durationSec, 0);
      const targetDims = getAspectDimensions(aspectRatio);
      let storedArtifactKey: string;
      let finalDurationSec = Math.round(dynamicDurationSum || context.script.totalDurationSec);
      let finalResolution = `${targetDims.width}x${targetDims.height}`;
      let finalFps = 30;

      // Ramificação por formato de saída: Vídeo/Motion (Remotion + FFmpeg), Post (SVG), Carrossel (JSON+SVG) ou Áudio (WAV)
      if (outputFormat === 'VIDEO' || outputFormat === 'MOTION') {
        await this.updateJobProgress(projectId, renderJobId, {
          status: 'RENDERING_VIDEO',
          progress: 34,
          audioTracksJson: audioTracks,
          stageMessage: `Iniciando renderização ${outputFormat} (${finalResolution}) · ${renderVersion}`,
        });

        const rendered = await this.renderer.renderMonthlyVideo({
          compositionProps: {
            projectName: project.name,
            clientName: project.clientName,
            productionTitle: context.production.title,
            referencePeriod: context.production.referencePeriod,
            periodicity: context.production.periodicity as Periodicity,
            outputFormat,
            aspectRatio,
            renderVersion,
            visualStyle: context.job.visualStyle as VisualStyle,
            avatarMode,
            avatarPlacement,
            lightPresenceMode,
            heygenAvatarId: context.job.heygenAvatarId,
            heygenVideoUrl,
            brandKit: context.config.brandKitJson,
            scenes: effectiveScenes,
            sceneAudios: audioTracks.map((t) => ({
              sceneNumber: t.sceneNumber,
              wordTimestamps: t.wordTimestamps,
            })),
            showCaptions: true,
          },
          sceneAudioBuffers,
          autoDucking: context.job.autoDucking,
          onProgress: async (pct, stageMessage) => {
            await this.updateJobProgress(projectId, renderJobId, {
              status: pct >= 85 ? 'MIXING_FFMPEG' : 'RENDERING_VIDEO',
              progress: pct,
              stageMessage,
            });
          },
        });

        const storedVideo = await this.storage.putObject({
          projectId,
          category: 'renders',
          productionId: context.production.id,
          filename: `${renderJobId}.mp4`,
          body: rendered.mp4Buffer,
          contentType: 'video/mp4',
        });
        storedArtifactKey = storedVideo.key;
        finalDurationSec = Math.max(1, Math.round(rendered.durationSec));
        finalResolution = rendered.resolution;
        finalFps = rendered.fps;
      } else if (outputFormat === 'POST') {
        finalResolution = '1080x1080';
        finalFps = 1;
        const escapeXml = (s: string) =>
          s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        const kpis = scenes.flatMap((s) => s.lockedIndicators).slice(0, 3);
        const bgStart = context.config.brandKitJson.primaryColor || '#252375';
        const accent = context.config.brandKitJson.accentColor || '#00DCEE';
        const summaryLine = escapeXml((scenes[1]?.narrationText ?? scenes[0]?.narrationText ?? '').slice(0, 150));

        const kpiCardsSvg = kpis
          .map((k, idx) => {
            const x = 64 + idx * 324;
            return `<g>
              <rect x="${x}" y="520" width="300" height="210" rx="22" fill="rgba(255,255,255,0.09)" stroke="rgba(0,220,238,0.35)" stroke-width="1.5"/>
              <text x="${x + 24}" y="575" fill="#AFAFAF" font-size="20" font-family="Inter, sans-serif">${escapeXml(k.label.slice(0, 24))}</text>
              <text x="${x + 24}" y="645" fill="#FFFFFF" font-size="44" font-weight="800" font-family="Space Grotesk, sans-serif">${escapeXml(k.valueText)}</text>
              <text x="${x + 24}" y="695" fill="${k.deltaText?.startsWith('-') ? '#FF005A' : '#00F39A'}" font-size="22" font-weight="700" font-family="Inter, sans-serif">${escapeXml(k.deltaText ?? 'Validado')}</text>
            </g>`;
          })
          .join('');

        const svgCard = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080">
          <defs>
            <linearGradient id="postBg" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="${bgStart}"/>
              <stop offset="100%" stop-color="#141245"/>
            </linearGradient>
            <pattern id="crossGrid" width="72" height="72" patternUnits="userSpaceOnUse">
              <path d="M 36 31 L 36 41 M 31 36 L 41 36" stroke="rgba(255,255,255,0.12)" stroke-width="1.5"/>
            </pattern>
          </defs>
          <rect width="1080" height="1080" fill="url(#postBg)"/>
          <rect width="1080" height="1080" fill="url(#crossGrid)"/>
          <rect x="64" y="64" width="220" height="54" rx="12" fill="#FFFFFF"/>
          <text x="86" y="100" fill="${bgStart}" font-size="28" font-weight="800" font-family="Space Grotesk, sans-serif">${DEFAULT_LAGOS_BRAND.brandName}</text>
          <rect x="304" y="64" width="260" height="54" rx="12" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.28)"/>
          <text x="326" y="99" fill="#FFFFFF" font-size="22" font-weight="700" font-family="Inter, sans-serif">${escapeXml(project.clientName)}</text>
          <text x="64" y="196" fill="${accent}" font-size="22" font-weight="700" letter-spacing="2" font-family="Inter, sans-serif">${escapeXml(context.production.referencePeriod.toUpperCase())} · ${context.job.visualStyle}</text>
          <text x="64" y="268" fill="#FFFFFF" font-size="48" font-weight="800" font-family="Space Grotesk, sans-serif">${escapeXml(context.production.title.slice(0, 38))}</text>
          <text x="64" y="340" fill="#CBD5E1" font-size="24" font-family="Inter, sans-serif">${escapeXml(summaryLine.slice(0, 58))}</text>
          <text x="64" y="378" fill="#CBD5E1" font-size="24" font-family="Inter, sans-serif">${escapeXml(summaryLine.slice(58, 118))}</text>
          ${kpiCardsSvg}
          <line x1="64" y1="920" x2="1016" y2="920" stroke="rgba(255,255,255,0.2)"/>
          <text x="64" y="975" fill="#AFAFAF" font-size="22" font-family="Inter, sans-serif">${escapeXml(context.config.brandKitJson.footerText)}</text>
          <text x="780" y="975" fill="${accent}" font-size="22" font-weight="700" font-family="Inter, sans-serif">${escapeXml(project.clientName)} × ${DEFAULT_LAGOS_BRAND.brandName}</text>
        </svg>`;
        const storedPost = await this.storage.putObject({
          projectId,
          category: 'renders',
          productionId: context.production.id,
          filename: `${renderJobId}.svg`,
          body: Buffer.from(svgCard, 'utf8'),
          contentType: 'image/svg+xml',
        });
        storedArtifactKey = storedPost.key;
      } else if (outputFormat === 'CAROUSEL') {
        finalResolution = '1080x1350';
        finalFps = 1;
        const escapeXml = (s: string) =>
          s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        const bgStart = context.config.brandKitJson.primaryColor || '#252375';
        const accent = context.config.brandKitJson.accentColor || '#00DCEE';

        const deck = {
          coBranding: coBrandingManifest,
          slidesCount: scenes.length,
          slides: scenes.map((s) => {
            const slideSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
              <defs>
                <linearGradient id="cbg${s.sceneNumber}" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stop-color="${bgStart}"/>
                  <stop offset="100%" stop-color="#141245"/>
                </linearGradient>
              </defs>
              <rect width="1080" height="1350" fill="url(#cbg${s.sceneNumber})"/>
              <text x="72" y="110" fill="${accent}" font-size="24" font-weight="700" font-family="Space Grotesk, sans-serif">SLIDE ${String(s.sceneNumber).padStart(2, '0')} / ${String(scenes.length).padStart(2, '0')} · ${escapeXml(project.clientName)} × ${DEFAULT_LAGOS_BRAND.brandName}</text>
              <text x="72" y="230" fill="#FFFFFF" font-size="52" font-weight="800" font-family="Space Grotesk, sans-serif">${escapeXml(s.onScreenTitle.slice(0, 36))}</text>
              <text x="72" y="300" fill="#AFAFAF" font-size="28" font-family="Inter, sans-serif">${escapeXml(s.onScreenSubtitle.slice(0, 56))}</text>
              <rect x="72" y="380" width="936" height="620" rx="28" fill="rgba(255,255,255,0.08)" stroke="rgba(0,220,238,0.35)" stroke-width="2"/>
              <text x="112" y="470" fill="#FFFFFF" font-size="30" font-family="Inter, sans-serif">${escapeXml(s.narrationText.slice(0, 52))}</text>
              <text x="112" y="522" fill="#FFFFFF" font-size="30" font-family="Inter, sans-serif">${escapeXml(s.narrationText.slice(52, 104))}</text>
              <text x="112" y="574" fill="#FFFFFF" font-size="30" font-family="Inter, sans-serif">${escapeXml(s.narrationText.slice(104, 156))}</text>
              <text x="112" y="920" fill="${accent}" font-size="22" font-weight="700" font-family="Inter, sans-serif">Fonte: ${escapeXml(s.sourceCitation)}</text>
              <text x="72" y="1240" fill="#AFAFAF" font-size="22" font-family="Inter, sans-serif">${escapeXml(context.config.brandKitJson.footerText)}</text>
            </svg>`;
            return {
              slideNumber: s.sceneNumber,
              title: s.onScreenTitle,
              subtitle: s.onScreenSubtitle,
              body: s.narrationText,
              sourceCitation: s.sourceCitation,
              clientLogoText: context.config.brandKitJson.clientLogoText,
              lagosLogoText: DEFAULT_LAGOS_BRAND.brandName,
              footerText: context.config.brandKitJson.footerText,
              svgMarkup: slideSvg,
            };
          }),
        };
        const storedDeck = await this.storage.putObject({
          projectId,
          category: 'renders',
          productionId: context.production.id,
          filename: `${renderJobId}_carousel.json`,
          body: Buffer.from(JSON.stringify(deck, null, 2), 'utf8'),
          contentType: 'application/json',
        });
        storedArtifactKey = storedDeck.key;
      } else {
        // AUDIO: concatena os frames PCM mantendo um único cabeçalho WAV válido + chunk LISTINFO de co-branding
        finalResolution = 'AUDIO_ONLY';
        finalFps = 1;
        const wavParts = sceneAudioBuffers.map((b) => b.buffer);
        let mergedWav: Buffer;
        if (wavParts.length > 0 && wavParts[0].length >= 44 && wavParts[0].toString('ascii', 0, 4) === 'RIFF') {
          const headerTemplate = Buffer.from(wavParts[0].subarray(0, 44));
          const pcmChunks = wavParts.map((buf) => (buf.length > 44 ? buf.subarray(44) : buf));
          const combinedPcm = Buffer.concat(pcmChunks);
          headerTemplate.writeUInt32LE(36 + combinedPcm.length, 4);
          headerTemplate.writeUInt32LE(combinedPcm.length, 40);
          mergedWav = Buffer.concat([headerTemplate, combinedPcm]);
        } else {
          mergedWav = Buffer.concat(wavParts);
        }
        const attributionTrailer = Buffer.from(
          `\nLISTINFO_LAGOS_COBRANDING:${project.clientName} x ${DEFAULT_LAGOS_BRAND.brandName}|${context.config.brandKitJson.footerText}`,
          'utf8',
        );
        const audioBody = Buffer.concat([
          mergedWav.length > 0 ? mergedWav : Buffer.from('RIFF', 'utf8'),
          attributionTrailer,
        ]);
        const storedAudio = await this.storage.putObject({
          projectId,
          category: 'renders',
          productionId: context.production.id,
          filename: `${renderJobId}.wav`,
          body: audioBody,
          contentType: 'audio/wav',
        });
        storedArtifactKey = storedAudio.key;
      }

      await recordProjectCost({
        db: this.db,
        projectId,
        productionId: context.production.id,
        provider: 'RENDERING',
        operation: `Renderização ${outputFormat} (${context.job.visualStyle})`,
        units: Math.max(5, finalDurationSec),
        userId: task.actor.userId,
        metadata: { renderJobId, outputFormat, resolution: finalResolution },
      });

      await withProjectContext(this.db, projectId, async (tx) => {
        await tx
          .update(renderJobs)
          .set({
            status: 'COMPLETED',
            progress: 100,
            stageMessage: `Saída ${outputFormat} concluída e pronta para aprovação humana`,
            audioTracksJson: audioTracks,
            outputVideoStorageKey: storedArtifactKey,
            outputArtifactManifestJson: {
              ...coBrandingManifest,
              storageKey: storedArtifactKey,
              resolution: finalResolution,
              syncedSceneTimings: audioTracks.map((t) => ({
                sceneNumber: t.sceneNumber,
                audioDurationSec: t.durationSec,
                sceneDurationSec: t.sceneDurationSec,
                durationInFrames: t.durationInFrames,
                providerName: t.providerName,
              })),
            },
            durationSec: Math.max(1, Math.round(finalDurationSec)),
            resolution: finalResolution,
            fps: finalFps,
            dualBrandingApplied: true,
            completedAt: new Date(),
          })
          .where(eq(renderJobs.id, renderJobId));

        await tx
          .update(productions)
          .set({
            status: 'PREVIEW_READY',
            currentRenderJobId: renderJobId,
            updatedAt: new Date(),
          })
          .where(eq(productions.id, context.production.id));

        await recordHistory(tx, {
          projectId,
          productionId: context.production.id,
          actionType: 'RENDER_COMPLETED',
          summary: `${outputFormat} renderizado (${finalResolution}) com identidade ${project.clientName} + Lagos`,
          details: {
            renderJobId,
            outputFormat,
            avatarMode,
            scriptVersionId: context.script.id,
            versionNumber: context.script.versionNumber,
            durationSec: Math.max(1, Math.round(finalDurationSec)),
          },
          actor: task.actor,
          actorProjectRole: task.actorRole,
        });
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Erro desconhecido na renderização';
      await withProjectContext(this.db, projectId, async (tx) => {
        await tx
          .update(renderJobs)
          .set({
            status: 'FAILED',
            stageMessage: 'Falha na renderização',
            errorMessage: msg,
          })
          .where(eq(renderJobs.id, renderJobId));
      });
    }
  }
}
