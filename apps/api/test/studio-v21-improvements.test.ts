import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { desc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DatabaseHandle } from '../src/db/client.js';
import { withProjectContext } from '../src/db/rls.js';
import { changeHistory } from '../src/db/schema.js';
import { runSeed, type SeededContext } from '../src/db/seed.js';
import type { VideoRendererProvider } from '../src/providers/renderer.provider.js';
import type { TtsProvider } from '../src/providers/tts.provider.js';

describe('Melhorias v2.1: Sugestões IA, Sincronia +0.4s/VTT, Exclusão de Vídeo e Subpastas Drive', () => {
  let tmpDir: string;
  let driveDir: string;
  let s3Dir: string;
  let dbHandle: DatabaseHandle;
  let seeded: SeededContext;
  let app: Awaited<ReturnType<typeof buildApp>>['app'];
  let renderQueue: Awaited<ReturnType<typeof buildApp>>['renderQueue'];

  const deterministicTts: TtsProvider = {
    async synthesizeScene({ text, durationHintSec }) {
      // Simula durações diferentes por cena para comprovar Audio-Driven Timing (+0.4s)
      const audioDur = Math.max(3.2, Number((text.length / 22).toFixed(2)) || durationHintSec);
      const wavHeader = Buffer.alloc(48);
      wavHeader.write('RIFF', 0);
      wavHeader.write('WAVE', 8);
      return {
        audioBuffer: wavHeader,
        contentType: 'audio/wav',
        extension: 'wav',
        durationSec: audioDur,
        wordTimestamps: text
          .split(/\s+/)
          .filter(Boolean)
          .map((w, idx) => ({
            word: w,
            startSec: Number((idx * 0.28).toFixed(2)),
            endSec: Number(((idx + 1) * 0.28).toFixed(2)),
          })),
        spokenText: text,
        providerName: 'local-wav-fallback',
      };
    },
  };

  let lastObservedCompositionDurations: number[] = [];

  const mockRenderer: VideoRendererProvider = {
    async renderMonthlyVideo({ compositionProps }) {
      lastObservedCompositionDurations = compositionProps.scenes.map((s) => s.durationSec);
      return {
        mp4Buffer: Buffer.from(`MP4_SYNC_${compositionProps.clientName}_LAGOS`, 'utf8'),
        durationSec: Math.round(
          compositionProps.scenes.reduce((acc, s) => acc + s.durationSec, 0),
        ),
        resolution: '1920x1080',
        fps: 30,
      };
    },
  };

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lagos-v21-'));
    s3Dir = path.join(tmpDir, 's3');
    driveDir = path.join(tmpDir, 'drive');
    const cfg = loadConfig({
      localS3Dir: s3Dir,
      localDriveOutboxDir: driveDir,
      defaultDriveExportFolderId: '1uOLoQ0__JO6i2RPfOChOneIePMkVWvm5',
    });
    dbHandle = await createDatabase({ pgliteDataDir: 'memory://' });
    seeded = await runSeed(dbHandle.db, cfg.defaultDriveExportFolderId);
    const built = await buildApp(dbHandle.db, cfg, { tts: deterministicTts, renderer: mockRenderer });
    app = built.app;
    renderQueue = built.renderQueue;
  });

  afterAll(async () => {
    await app.close();
    await dbHandle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('gera 4-6 sugestões de prompts IA, sincroniza cenas (+0.4s/VTT), exporta para subpasta do cliente e permite excluir produção descartada', async () => {
    const analistaToken = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'ana@lagos.studio', password: 'Senha@123' },
      })
    ).json().token as string;

    const aprovadorToken = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'roberto.aprovador@lagos.studio', password: 'Senha@123' },
      })
    ).json().token as string;

    // 1. Criar produção na FEBRABAN e ingerir PDF
    const prodRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        title: 'Relatório Executivo Diretoria',
        periodicity: 'MONTHLY',
        outputFormat: 'VIDEO',
        referencePeriod: 'Outubro 2026',
      },
    });
    expect(prodRes.statusCode).toBe(201);
    const productionId = prodRes.json().production.id as string;

    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/load-sample-pdf`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });

    // 2. Gerar sugestões inteligentes de prompts contextualizadas ao PDF carregado
    const sugRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/prompt-suggestions`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    expect(sugRes.statusCode).toBe(200);
    const suggestions = sugRes.json().suggestions as Array<{ id: string; prompt: string; title: string }>;
    expect(suggestions.length).toBeGreaterThanOrEqual(4);
    expect(suggestions.length).toBeLessThanOrEqual(6);

    // 3. Gerar roteiro v1 e aplicar uma sugestão da IA (v2) preservando indicadores travados
    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/generate-script`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });

    const promptApplyRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/prompt-edit`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: { prompt: suggestions[0].prompt },
    });
    expect(promptApplyRes.statusCode).toBe(201);
    expect(promptApplyRes.json().scriptVersion.versionNumber).toBe(2);

    // 4. Aprovar roteiro (RF-V03) e renderizar com sincronia áudio + 0.4s
    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/approve-script`,
      headers: { authorization: `Bearer ${aprovadorToken}` },
    });

    const renderRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/render`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        voiceId: 'EXAVITQu4vr4xnSDxMaL',
        visualStyle: 'INSTITUCIONAL',
        autoDucking: true,
        avatarMode: 'NONE',
      },
    });
    expect(renderRes.statusCode).toBe(202);
    const renderJobId = renderRes.json().renderJob.id as string;
    await renderQueue.waitForIdle();

    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    const rj = detailRes.json().renderJobs[0];
    expect(rj.status).toBe('COMPLETED');
    expect(rj.audioTracksJson.length).toBe(6);

    // Verifica que sceneDurationSec === durationSec + 0.4 e frames === Math.round(sceneDurationSec * 30)
    for (let i = 0; i < rj.audioTracksJson.length; i++) {
      const tr = rj.audioTracksJson[i];
      expect(tr.sceneDurationSec).toBeCloseTo(tr.durationSec + 0.4, 2);
      expect(tr.durationInFrames).toBe(Math.round(tr.sceneDurationSec * 30));
      expect(lastObservedCompositionDurations[i]).toBeCloseTo(tr.sceneDurationSec, 2);
    }

    // Verifica geração de legendas VTT e SRT sincronizadas
    const vttRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/captions.vtt`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    expect(vttRes.statusCode).toBe(200);
    expect(vttRes.body).toContain('WEBVTT');
    expect(vttRes.body).toContain('-->');

    const srtRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/captions.vtt?format=srt`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    expect(srtRes.statusCode).toBe(200);
    expect(srtRes.body).toContain('1\n00:00:');

    // 5. Aprovar final (RF-V04) e exportar para subpasta do cliente FEBRABAN na pasta raiz oficial
    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/approve-final-video`,
      headers: { authorization: `Bearer ${aprovadorToken}` },
      payload: {
        renderJobId,
        checklist: { audioReviewed: true, dataVerified: true, brandVerified: true },
      },
    });

    const expRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/export`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    expect(expRes.statusCode).toBe(201);
    const expRecord = expRes.json().exportRecord;
    expect(expRecord.driveFolderId).toBe('1uOLoQ0__JO6i2RPfOChOneIePMkVWvm5/FEBRABAN');
    expect(expRecord.exportedFilename).toMatch(/^FEBRABAN_OUTUBRO_2026_.*_v02\.mp4$/);
    expect(expRecord.driveWebViewLink).toContain('1uOLoQ0__JO6i2RPfOChOneIePMkVWvm5');

    const exportedPath = path.join(
      driveDir,
      '1uOLoQ0__JO6i2RPfOChOneIePMkVWvm5',
      'FEBRABAN',
      expRecord.exportedFilename,
    );
    expect(fs.existsSync(exportedPath)).toBe(true);

    // 6. Testar exclusão de vídeo descartado (segurança de permissão + limpeza física + auditoria RF-V05)
    const prodDiscardRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        title: 'Vídeo Reprovado para Descarte',
        periodicity: 'MONTHLY',
        outputFormat: 'VIDEO',
        referencePeriod: 'Novembro 2026',
      },
    });
    const discardId = prodDiscardRes.json().production.id as string;
    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${discardId}/load-sample-pdf`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${discardId}/generate-script`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${discardId}/approve-script`,
      headers: { authorization: `Bearer ${aprovadorToken}` },
    });
    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${discardId}/render`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: { voiceId: 'EXAVITQu4vr4xnSDxMaL', visualStyle: 'INSTITUCIONAL', avatarMode: 'NONE' },
    });
    await renderQueue.waitForIdle();

    const renderDir = path.join(s3Dir, 'projects', seeded.febrabanProjectId, 'renders', discardId);
    expect(fs.existsSync(renderDir)).toBe(true);

    // APROVADOR sem papel editorial não pode excluir produção
    const forbiddenDel = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${discardId}`,
      headers: { authorization: `Bearer ${aprovadorToken}` },
    });
    expect(forbiddenDel.statusCode).toBe(403);

    // ANALISTA exclui com sucesso, remove arquivos físicos do storage e grava auditoria
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${discardId}`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().deleted).toBe(true);
    expect(delRes.json().deletedFilesCount).toBeGreaterThan(0);
    expect(fs.existsSync(renderDir)).toBe(false);

    // Confirma log PRODUCTION_DELETED gravado em change_history
    const auditLogs = await withProjectContext(dbHandle.db, seeded.febrabanProjectId, (tx) =>
      tx
        .select()
        .from(changeHistory)
        .where(eq(changeHistory.actionType, 'PRODUCTION_DELETED'))
        .orderBy(desc(changeHistory.createdAt)),
    );
    expect(auditLogs.length).toBeGreaterThanOrEqual(1);
    expect(auditLogs[0].summary).toContain('Vídeo Reprovado para Descarte');
  });
});
