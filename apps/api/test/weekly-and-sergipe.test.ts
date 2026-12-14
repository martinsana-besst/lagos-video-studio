import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DatabaseHandle } from '../src/db/client.js';
import { runSeed, type SeededContext } from '../src/db/seed.js';

describe('Compilação semanal (7 dias seg-dom), dias faltando e Governo de Sergipe por configuração', () => {
  let tmpDir: string;
  let dbHandle: DatabaseHandle;
  let seeded: SeededContext;
  let app: Awaited<ReturnType<typeof buildApp>>['app'];

  let febrabanAnalistaToken: string;
  let sergipeAnalistaToken: string;
  let sergipeAprovadorToken: string;
  let adminToken: string;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lagos-weekly-'));
    const cfg = loadConfig({
      localS3Dir: path.join(tmpDir, 's3'),
      localDriveOutboxDir: path.join(tmpDir, 'drive'),
    });
    dbHandle = await createDatabase({ pgliteDataDir: 'memory://' });
    seeded = await runSeed(dbHandle.db, cfg.defaultDriveExportFolderId);
    const built = await buildApp(dbHandle.db, cfg);
    app = built.app;

    febrabanAnalistaToken = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'mariana.analista@lagos.studio', password: 'Senha@123' },
      })
    ).json().token;

    sergipeAnalistaToken = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'sergipe.analista@lagos.studio', password: 'Senha@123' },
      })
    ).json().token;

    sergipeAprovadorToken = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'sergipe.aprovador@lagos.studio', password: 'Senha@123' },
      })
    ).json().token;

    adminToken = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'admin@lagos.studio', password: 'Senha@123' },
      })
    ).json().token;
  });

  afterAll(async () => {
    await app.close();
    await dbHandle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('consolida semana completa com 7 PDFs diários (seg–dom) e mantém Mensal como principal na FEBRABAN (RF-D05, RF-A06, RF-R06, RF-R07)', async () => {
    const febrabanCfgRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.febrabanProjectId}`,
      headers: { authorization: `Bearer ${febrabanAnalistaToken}` },
    });
    expect(febrabanCfgRes.statusCode).toBe(200);
    expect(febrabanCfgRes.json().config.defaultPeriodicity).toBe('MONTHLY');
    expect(febrabanCfgRes.json().config.enabledPeriodicities).toContain('WEEKLY');

    const prodRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions`,
      headers: { authorization: `Bearer ${febrabanAnalistaToken}` },
      payload: {
        title: 'Semana FEBRABAN 01-07 Dez',
        periodicity: 'WEEKLY',
        referencePeriod: '01-07 dez. 2026',
      },
    });
    expect(prodRes.statusCode).toBe(201);
    const prodId = prodRes.json().production.id;

    // Upload 7 PDFs diários (seg-dom)
    const ingestRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${prodId}/load-sample-weekly-pdfs`,
      headers: { authorization: `Bearer ${febrabanAnalistaToken}` },
      payload: { days: [1, 2, 3, 4, 5, 6, 7] },
    });
    expect(ingestRes.statusCode).toBe(201);
    expect(ingestRes.json().analytics.completenessJson.isComplete).toBe(true);
    expect(ingestRes.json().analytics.completenessJson.presentCount).toBe(7);

    const scriptRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${prodId}/generate-script`,
      headers: { authorization: `Bearer ${febrabanAnalistaToken}` },
      payload: {},
    });
    expect(scriptRes.statusCode).toBe(201);
    const scenes = scriptRes.json().scriptVersion.scenesJson;
    expect(scenes.some((s: { sceneType: string }) => s.sceneType === 'TRENDS_COMPARISON')).toBe(true);
  });

  it('avisa e exige decisão quando falta dia na semana (6/7 PDFs), permitindo seguir com justificativa ou bloquear no modo STRICT_BLOCK', async () => {
    const prodRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions`,
      headers: { authorization: `Bearer ${febrabanAnalistaToken}` },
      payload: {
        title: 'Semana Incompleta (Sem Domingo)',
        periodicity: 'WEEKLY',
        referencePeriod: '08-14 dez. 2026',
      },
    });
    const prodId = prodRes.json().production.id;

    // Envia apenas 6 dias (seg-sab, faltando domingo=7)
    const ingestRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${prodId}/load-sample-weekly-pdfs`,
      headers: { authorization: `Bearer ${febrabanAnalistaToken}` },
      payload: { days: [1, 2, 3, 4, 5, 6] },
    });
    expect(ingestRes.statusCode).toBe(201);
    expect(ingestRes.json().analytics.completenessJson.isComplete).toBe(false);
    expect(ingestRes.json().analytics.completenessJson.missingDays).toEqual([7]);
    expect(ingestRes.json().analytics.completenessJson.missingLabels).toContain('Domingo');

    // Tentativa padrão bloqueia preventivamente perguntando decisão
    const blockedRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${prodId}/generate-script`,
      headers: { authorization: `Bearer ${febrabanAnalistaToken}` },
      payload: {},
    });
    expect(blockedRes.statusCode).toBe(422);
    expect(blockedRes.json().code).toBe('INCOMPLETE_PERIOD_DECISION_REQUIRED');

    // Analista opta por seguir com justificativa -> gera roteiro e registra no histórico
    const proceedRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${prodId}/generate-script`,
      headers: { authorization: `Bearer ${febrabanAnalistaToken}` },
      payload: {
        confirmIncomplete: true,
        justification: 'Feriado sem boletim emitido no domingo',
      },
    });
    expect(proceedRes.statusCode).toBe(201);
    expect(proceedRes.json().scriptVersion.scenesJson[0].narrationText).toContain('6/7');

    // Verifica modo STRICT_BLOCK em nova produção
    const projCfg = (
      await app.inject({
        method: 'GET',
        url: `/api/projects/${seeded.febrabanProjectId}`,
        headers: { authorization: `Bearer ${adminToken}` },
      })
    ).json().config;

    await app.inject({
      method: 'PUT',
      url: `/api/projects/${seeded.febrabanProjectId}/config`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        brandKit: projCfg.brandKitJson,
        enabledPeriodicities: projCfg.enabledPeriodicities,
        defaultPeriodicity: projCfg.defaultPeriodicity,
        allowedStyles: projCfg.allowedStyles,
        defaultStyle: projCfg.defaultStyle,
        defaultAspectRatio: '16:9',
        voiceConfig: projCfg.voiceConfigJson,
        validationRules: projCfg.validationRulesJson,
        allowInternalCartoonAvatar: false,
        incompletePeriodPolicy: 'STRICT_BLOCK',
      },
    });

    const strictProdRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions`,
      headers: { authorization: `Bearer ${febrabanAnalistaToken}` },
      payload: {
        title: 'Semana Estrita Incompleta',
        periodicity: 'WEEKLY',
        referencePeriod: '15-21 dez. 2026',
      },
    });
    const strictId = strictProdRes.json().production.id;
    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${strictId}/load-sample-weekly-pdfs`,
      headers: { authorization: `Bearer ${febrabanAnalistaToken}` },
      payload: { days: [1, 2, 3, 4, 5] },
    });

    const strictBlocked = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${strictId}/generate-script`,
      headers: { authorization: `Bearer ${febrabanAnalistaToken}` },
      payload: { confirmIncomplete: true, justification: 'Tentativa' },
    });
    expect(strictBlocked.statusCode).toBe(422);
    expect(strictBlocked.json().code).toBe('INCOMPLETE_PERIOD_BLOCKED');
  });

  it('aplica exatamente a mesma lógica ao Governo de Sergipe apenas por configuração e mantém isolamento total contra FEBRABAN', async () => {
    const sergipeCfg = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.sergipeProjectId}`,
      headers: { authorization: `Bearer ${sergipeAnalistaToken}` },
    });
    expect(sergipeCfg.statusCode).toBe(200);
    expect(sergipeCfg.json().config.defaultPeriodicity).toBe('WEEKLY');
    expect(sergipeCfg.json().config.brandKitJson.clientLogoText).toBe('GOVERNO DE SERGIPE');

    // Sergipe analista não acessa FEBRABAN (403)
    const crossDenied = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.febrabanProjectId}`,
      headers: { authorization: `Bearer ${sergipeAnalistaToken}` },
    });
    expect(crossDenied.statusCode).toBe(403);

    // Fluxo semanal completo em Governo de Sergipe
    const prodRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.sergipeProjectId}/productions`,
      headers: { authorization: `Bearer ${sergipeAnalistaToken}` },
      payload: {
        title: 'Boletim Semanal Sergipe',
        periodicity: 'WEEKLY',
        referencePeriod: '01-07 dez. 2026',
      },
    });
    expect(prodRes.statusCode).toBe(201);
    const prodId = prodRes.json().production.id;

    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.sergipeProjectId}/productions/${prodId}/load-sample-weekly-pdfs`,
      headers: { authorization: `Bearer ${sergipeAnalistaToken}` },
      payload: { days: [1, 2, 3, 4, 5, 6, 7] },
    });

    const scriptRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.sergipeProjectId}/productions/${prodId}/generate-script`,
      headers: { authorization: `Bearer ${sergipeAnalistaToken}` },
      payload: {},
    });
    expect(scriptRes.statusCode).toBe(201);
    expect(scriptRes.json().scriptVersion.scenesJson[0].narrationText).toContain('Governo de Sergipe');

    const approveScriptRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.sergipeProjectId}/productions/${prodId}/approve-script`,
      headers: { authorization: `Bearer ${sergipeAprovadorToken}` },
    });
    expect(approveScriptRes.statusCode).toBe(200);
  });
});
