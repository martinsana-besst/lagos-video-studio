import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DatabaseHandle } from '../src/db/client.js';
import { runSeed, type SeededContext } from '../src/db/seed.js';
import type { VideoRendererProvider } from '../src/providers/renderer.provider.js';

describe('Bloqueio de exportação sem aprovação final e regras de governança (RF-V03, RF-V04, RF-P06a)', () => {
  let tmpDir: string;
  let dbHandle: DatabaseHandle;
  let seeded: SeededContext;
  let app: Awaited<ReturnType<typeof buildApp>>['app'];
  let renderQueue: Awaited<ReturnType<typeof buildApp>>['renderQueue'];

  let analistaToken: string;
  let aprovadorToken: string;
  let productionId: string;

  const fastMockRenderer: VideoRendererProvider = {
    async renderMonthlyVideo({ compositionProps }) {
      const fakeMp4 = Buffer.from('00000018667479706d703432000000006d70343269736f6d', 'hex');
      const durationSec = compositionProps.scenes.reduce((acc, s) => acc + s.durationSec, 0);
      return {
        mp4Buffer: fakeMp4,
        durationSec,
        resolution: '1920x1080',
        fps: 30,
      };
    },
  };

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lagos-gate-'));
    const cfg = loadConfig({
      localS3Dir: path.join(tmpDir, 's3'),
      localDriveOutboxDir: path.join(tmpDir, 'drive'),
    });
    dbHandle = await createDatabase({ pgliteDataDir: 'memory://' });
    seeded = await runSeed(dbHandle.db, cfg.defaultDriveExportFolderId);
    const built = await buildApp(dbHandle.db, cfg, { renderer: fastMockRenderer });
    app = built.app;
    renderQueue = built.renderQueue;

    analistaToken = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'mariana.analista@lagos.studio', password: 'Senha@123' },
      })
    ).json().token;

    aprovadorToken = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'roberto.aprovador@lagos.studio', password: 'Senha@123' },
      })
    ).json().token;

    const prodRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        title: 'FEBRABAN Mensal · Gate Teste',
        periodicity: 'MONTHLY',
        referencePeriod: 'Setembro 2026',
      },
    });
    productionId = prodRes.json().production.id;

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
  });

  afterAll(async () => {
    await app.close();
    await dbHandle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('bloqueia renderização sem aprovação prévia do roteiro (RF-V03) e bloqueia avatar cartoon para cliente (RF-P06a)', async () => {
    const blockedAvatar = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/render`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        voiceId: 'EXAVITQu4vr4xnSDxMaL',
        visualStyle: 'INSTITUCIONAL',
        autoDucking: true,
        avatarMode: 'CARTOON_ANIME',
      },
    });
    expect(blockedAvatar.statusCode).toBe(403);
    expect(blockedAvatar.json().code).toBe('INTERNAL_AVATAR_FORBIDDEN_FOR_CLIENT');

    const blockedRender = await app.inject({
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
    expect(blockedRender.statusCode).toBe(422);
    expect(blockedRender.json().code).toBe('SCRIPT_APPROVAL_REQUIRED');
  });

  it('bloqueia exportação sem aprovação final mesmo após renderização concluída e só libera após aprovação humana', async () => {
    // Analista não pode aprovar roteiro
    const analistaApproveScript = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/approve-script`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    expect(analistaApproveScript.statusCode).toBe(403);

    // Aprovador aprova roteiro
    const approveScript = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/approve-script`,
      headers: { authorization: `Bearer ${aprovadorToken}` },
    });
    expect(approveScript.statusCode).toBe(200);

    // Enfileira e conclui renderização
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
    const renderJobId = renderRes.json().renderJob.id;
    await renderQueue.waitForIdle();

    // TENTATIVA 1 DE EXPORTAR SEM APROVAÇÃO FINAL -> BLOQUEADA!
    const blockedExport = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/export`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    expect(blockedExport.statusCode).toBe(403);
    expect(blockedExport.json().code).toBe('EXPORT_REQUIRES_FINAL_APPROVAL');

    // Nenhum arquivo no outbox do Drive
    const driveOutboxDir = path.join(tmpDir, 'drive', '1uOLoQ0__JO6i2RPfOChOneIePMkVWvm5');
    expect(fs.existsSync(driveOutboxDir)).toBe(false);

    // Analista não pode aprovar vídeo final
    const analistaFinalApprove = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/approve-final-video`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        renderJobId,
        checklist: { audioReviewed: true, dataVerified: true, brandVerified: true },
      },
    });
    expect(analistaFinalApprove.statusCode).toBe(403);

    // Aprovador registra aprovação final humana
    const finalApprove = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/approve-final-video`,
      headers: { authorization: `Bearer ${aprovadorToken}` },
      payload: {
        renderJobId,
        checklist: { audioReviewed: true, dataVerified: true, brandVerified: true },
      },
    });
    expect(finalApprove.statusCode).toBe(200);

    // Agora Exportação para pasta única do Drive deve funcionar
    const exportOk = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/export`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    expect(exportOk.statusCode).toBe(201);
    expect(exportOk.json().exportRecord.driveFolderId).toBe(
      '1uOLoQ0__JO6i2RPfOChOneIePMkVWvm5/FEBRABAN',
    );

    // Se analista editar o roteiro por prompt (v2), a aprovação anterior é invalidada e exportação volta a ser bloqueada!
    const editPrompt = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/prompt-edit`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: { prompt: 'Deixar abertura mais curta e direta', targetSceneNumber: 1 },
    });
    expect(editPrompt.statusCode).toBe(201);

    const blockedAfterEdit = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/export`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    expect(blockedAfterEdit.statusCode).toBe(422);
    expect(blockedAfterEdit.json().code).toBe('EXPORT_REQUIRES_COMPLETED_RENDER');
  });
});
