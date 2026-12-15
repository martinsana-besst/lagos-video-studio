import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DatabaseHandle } from '../src/db/client.js';
import { runSeed, type SeededContext } from '../src/db/seed.js';

describe('Fluxo ponta a ponta FEBRABAN Mensal com renderização real Remotion + FFmpeg', () => {
  let tmpDir: string;
  let dbHandle: DatabaseHandle;
  let seeded: SeededContext;
  let app: Awaited<ReturnType<typeof buildApp>>['app'];
  let renderQueue: Awaited<ReturnType<typeof buildApp>>['renderQueue'];

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lagos-e2e-'));
    const cfg = loadConfig({
      localS3Dir: path.join(tmpDir, 's3'),
      localDriveOutboxDir: path.join(tmpDir, 'drive'),
    });
    dbHandle = await createDatabase({ pgliteDataDir: 'memory://' });
    seeded = await runSeed(dbHandle.db, cfg.defaultDriveExportFolderId);
    const built = await buildApp(dbHandle.db, cfg);
    app = built.app;
    renderQueue = built.renderQueue;
  });

  afterAll(async () => {
    await app.close();
    await dbHandle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('executa o ciclo completo: PDF -> Segmentação -> Validação -> Roteiro -> Prompt -> Aprovação -> Render MP4 real -> Aprovação Final -> Exportação Drive -> Histórico', async () => {
    const analistaToken = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'mariana.analista@lagos.studio', password: 'Senha@123' },
      })
    ).json().token;

    const aprovadorToken = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'roberto.aprovador@lagos.studio', password: 'Senha@123' },
      })
    ).json().token;

    // 1. Criar produção mensal FEBRABAN
    const prodRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        title: 'Relatório Mensal FEBRABAN · Setembro 2026',
        periodicity: 'MONTHLY',
        referencePeriod: 'Setembro 2026',
      },
    });
    expect(prodRes.statusCode).toBe(201);
    const productionId = prodRes.json().production.id;

    // 2. Carregar PDF real gerado com pdf-lib, extrair páginas, segmentar e validar
    const ingestRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/load-sample-pdf`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    expect(ingestRes.statusCode).toBe(201);
    expect(ingestRes.json().document.pageCount).toBe(6);
    expect(ingestRes.json().validation.overallPassed).toBe(true);

    // 3. Gerar roteiro inicial em cenas (v1)
    const scriptV1Res = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/generate-script`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    expect(scriptV1Res.statusCode).toBe(201);
    expect(scriptV1Res.json().scriptVersion.scenesJson.length).toBe(6);

    // 4. Editar roteiro por prompt (v2) preservando os indicadores travados na fonte
    const promptEditRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/prompt-edit`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        prompt: 'Deixar abertura mais executiva e formal',
        targetSceneNumber: 1,
      },
    });
    expect(promptEditRes.statusCode).toBe(201);
    const v2 = promptEditRes.json().scriptVersion;
    expect(v2.versionNumber).toBe(2);
    expect(v2.scenesJson[1].lockedIndicators[0].valueText).toBe('1.240');

    // 5. Aprovar roteiro v2
    const approveScriptRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/approve-script`,
      headers: { authorization: `Bearer ${aprovadorToken}` },
    });
    expect(approveScriptRes.statusCode).toBe(200);

    // 6. Enfileirar e executar renderização REAL com Remotion + FFmpeg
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

    const jobsRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/render-jobs`,
      headers: { authorization: `Bearer ${aprovadorToken}` },
    });
    const latestJob = jobsRes.json().renderJobs[0];
    expect(latestJob.errorMessage).toBeNull();
    expect(latestJob.status).toBe('COMPLETED');

    // 7. Conferir preview MP4 real no endpoint de preview
    const previewRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/preview-video`,
      headers: { authorization: `Bearer ${aprovadorToken}` },
    });
    expect(previewRes.statusCode).toBe(200);
    const mp4Buf = previewRes.rawPayload;
    expect(mp4Buf.length).toBeGreaterThan(10_000);
    expect(mp4Buf.subarray(4, 8).toString('ascii')).toBe('ftyp');

    // 8. Aprovação humana final e Exportação para pasta única do Drive
    const approveFinalRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/approve-final-video`,
      headers: { authorization: `Bearer ${aprovadorToken}` },
      payload: {
        renderJobId,
        checklist: { audioReviewed: true, dataVerified: true, brandVerified: true },
      },
    });
    expect(approveFinalRes.statusCode).toBe(200);

    const exportRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/export`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    expect(exportRes.statusCode).toBe(201);
    const exportedFilename = exportRes.json().exportRecord.exportedFilename as string;
    const driveFolderId = exportRes.json().exportRecord.driveFolderId as string;
    expect(driveFolderId).toBe('1uOLoQ0__JO6i2RPfOChOneIePMkVWvm5/FEBRABAN');
    const driveOutboxFile = path.join(
      tmpDir,
      'drive',
      ...driveFolderId.split('/'),
      exportedFilename,
    );
    expect(fs.existsSync(driveOutboxFile)).toBe(true);
    expect(fs.statSync(driveOutboxFile).size).toBe(mp4Buf.length);

    // 9. Verificar histórico de alterações com autor e data (RF-V05)
    const historyRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${productionId}/history`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    expect(historyRes.statusCode).toBe(200);
    const actions = historyRes.json().history.map((h: { actionType: string }) => h.actionType);
    expect(actions).toContain('PRODUCTION_CREATED');
    expect(actions).toContain('PDF_UPLOADED_AND_SEGMENTED');
    expect(actions).toContain('SCRIPT_GENERATED');
    expect(actions).toContain('SCRIPT_PROMPT_EDITED');
    expect(actions).toContain('SCRIPT_APPROVED');
    expect(actions).toContain('RENDER_COMPLETED');
    expect(actions).toContain('FINAL_VIDEO_APPROVED');
    expect(actions).toContain('VIDEO_EXPORTED_TO_DRIVE');
  });
});
