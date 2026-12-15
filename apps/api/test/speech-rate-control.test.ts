import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { desc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clampSpeechRate, computeEffectiveSceneDurationSec } from '@lagos/shared';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DatabaseHandle } from '../src/db/client.js';
import { withProjectContext } from '../src/db/rls.js';
import { changeHistory } from '../src/db/schema.js';
import { runSeed, type SeededContext } from '../src/db/seed.js';
import type { VideoRendererProvider } from '../src/providers/renderer.provider.js';
import type { TtsProvider } from '../src/providers/tts.provider.js';

describe('Controle de Velocidade da Narração e Cenas (0.75x – 1.50x)', () => {
  let tmpDir: string;
  let dbHandle: DatabaseHandle;
  let seeded: SeededContext;
  let app: Awaited<ReturnType<typeof buildApp>>['app'];
  let renderQueue: Awaited<ReturnType<typeof buildApp>>['renderQueue'];

  const ttsCalls: Array<{ text: string; speed: number }> = [];
  let capturedCompositionDurations: number[] = [];

  const speedAwareTts: TtsProvider = {
    async synthesizeScene({ text, speed = 1.0 }) {
      ttsCalls.push({ text, speed });
      const baseSec = 9.0;
      const durationSec = Number((baseSec / speed).toFixed(2));
      const wav = Buffer.alloc(48);
      wav.write('RIFF', 0);
      wav.write('WAVE', 8);
      return {
        audioBuffer: wav,
        contentType: 'audio/wav',
        extension: 'wav',
        durationSec,
        wordTimestamps: text
          .split(/\s+/)
          .filter(Boolean)
          .map((w, i) => ({
            word: w,
            startSec: Number(((i * 0.3) / speed).toFixed(2)),
            endSec: Number((((i + 1) * 0.3) / speed).toFixed(2)),
          })),
        spokenText: text,
        providerName: 'elevenlabs',
      };
    },
  };

  const mockRenderer: VideoRendererProvider = {
    async renderMonthlyVideo({ compositionProps }) {
      capturedCompositionDurations = compositionProps.scenes.map((s) => s.durationSec);
      return {
        mp4Buffer: Buffer.from(`MP4_SPEED_${compositionProps.clientName}`, 'utf8'),
        durationSec: Math.round(
          compositionProps.scenes.reduce((acc, s) => acc + s.durationSec, 0),
        ),
        resolution: '1920x1080',
        fps: 30,
      };
    },
  };

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lagos-speech-rate-'));
    const cfg = loadConfig({
      localS3Dir: path.join(tmpDir, 's3'),
      localDriveOutboxDir: path.join(tmpDir, 'drive'),
    });
    dbHandle = await createDatabase({ pgliteDataDir: 'memory://' });
    seeded = await runSeed(dbHandle.db, cfg.defaultDriveExportFolderId);
    const built = await buildApp(dbHandle.db, cfg, {
      tts: speedAwareTts,
      renderer: mockRenderer,
    });
    app = built.app;
    renderQueue = built.renderQueue;
  });

  afterAll(async () => {
    await app.close();
    await dbHandle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('calcula duração proporcional (ex.: 12.0s em 1.2x -> 10.0s) e respeita limites 0.75x..1.50x', () => {
    expect(clampSpeechRate(undefined)).toBe(1.0);
    expect(clampSpeechRate(0.5)).toBe(0.75);
    expect(clampSpeechRate(1.9)).toBe(1.5);
    expect(clampSpeechRate(1.15001)).toBe(1.15);

    expect(computeEffectiveSceneDurationSec(12, 1.2)).toBe(10.0);
    expect(computeEffectiveSceneDurationSec(12, 1.2, 0.75)).toBe(16.0);
  });

  it('persiste velocidade global e por cena, registra auditoria e aplica no TTS e Remotion da renderização final', async () => {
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

    const prodRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        title: 'Resumo Ritmo Ajustável',
        periodicity: 'MONTHLY',
        outputFormat: 'VIDEO',
        referencePeriod: 'Dezembro 2026',
      },
    });
    expect(prodRes.statusCode).toBe(201);
    const productionId = prodRes.json().production.id as string;
    expect(prodRes.json().production.speechRate).toBe(1.0);

    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/load-sample-pdf`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/generate-script`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });

    // Valida limites (0.75x .. 1.50x) e permissão de APROVADOR (403)
    const invalidRes = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/speech-rate`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: { speechRate: 1.8 },
    });
    expect(invalidRes.statusCode).toBe(400);

    const forbiddenRes = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/speech-rate`,
      headers: { authorization: `Bearer ${aprovadorToken}` },
      payload: { speechRate: 1.2 },
    });
    expect(forbiddenRes.statusCode).toBe(403);

    // Aplica velocidade global 1.25x e ajuste individual 0.90x na Cena 2
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/speech-rate`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        speechRate: 1.25,
        sceneRates: { '2': 0.9 },
      },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().speechRate).toBe(1.25);
    expect(patchRes.json().scriptVersion.scenesJson[1].speechRate).toBe(0.9);

    // Verifica histórico SPEECH_RATE_UPDATED
    const historyRows = await withProjectContext(dbHandle.db, seeded.febrabanProjectId, (tx) =>
      tx
        .select()
        .from(changeHistory)
        .where(eq(changeHistory.actionType, 'SPEECH_RATE_UPDATED'))
        .orderBy(desc(changeHistory.createdAt)),
    );
    expect(historyRows.length).toBeGreaterThanOrEqual(1);
    expect(historyRows[0].summary).toContain('Velocidade ajustada para 1.25x');

    // Testa preview de voz com speed=1.25
    ttsCalls.length = 0;
    const voiceRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/voice-preview`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: { voiceId: 'EXAVITQu4vr4xnSDxMaL', text: 'Teste de velocidade', speed: 1.25 },
    });
    expect(voiceRes.statusCode).toBe(200);
    expect(voiceRes.headers['x-tts-speed']).toBe('1.25');
    expect(ttsCalls[0].speed).toBe(1.25);

    // Aprova roteiro e solicita renderização herdando velocidade salva (1.25x + 0.90x na Cena 2)
    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/approve-script`,
      headers: { authorization: `Bearer ${aprovadorToken}` },
    });

    ttsCalls.length = 0;
    const renderRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/render`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        voiceId: 'EXAVITQu4vr4xnSDxMaL',
        visualStyle: 'INSTITUCIONAL',
        avatarMode: 'NONE',
      },
    });
    expect(renderRes.statusCode).toBe(202);
    expect(renderRes.json().renderJob.speechRate).toBe(1.25);
    await renderQueue.waitForIdle();

    // Confirma que Cena 1 usou 1.25x (7.2s TTS + 0.4s = 7.6s) e Cena 2 usou 0.90x (10.0s TTS + 0.4s = 10.4s)
    expect(ttsCalls[0].speed).toBe(1.25);
    expect(ttsCalls[1].speed).toBe(0.9);
    expect(ttsCalls[2].speed).toBe(1.25);

    expect(capturedCompositionDurations[0]).toBeCloseTo(7.6, 2);
    expect(capturedCompositionDurations[1]).toBeCloseTo(10.4, 2);

    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    const rj = detailRes.json().renderJobs[0];
    expect(rj.speechRate).toBe(1.25);
    expect(rj.audioTracksJson[0].speechRate).toBe(1.25);
    expect(rj.audioTracksJson[1].speechRate).toBe(0.9);
    expect(rj.audioTracksJson[0].durationInFrames).toBeLessThan(rj.audioTracksJson[1].durationInFrames);
  });
});
