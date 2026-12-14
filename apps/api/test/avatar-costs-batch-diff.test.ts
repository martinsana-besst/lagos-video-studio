import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DatabaseHandle } from '../src/db/client.js';
import { runSeed, type SeededContext } from '../src/db/seed.js';
import type { VideoRendererProvider } from '../src/providers/renderer.provider.js';
import type { ConnectorHttpFetcher } from '../src/services/data-connector.service.js';

describe('Etapa 5: Avatar cartoon/HeyGen, Custos, Conectores API, Agendamentos/Lote e Diff de Versões', () => {
  let tmpDir: string;
  let dbHandle: DatabaseHandle;
  let seeded: SeededContext;
  let app: Awaited<ReturnType<typeof buildApp>>['app'];
  let renderQueue: Awaited<ReturnType<typeof buildApp>>['renderQueue'];
  let adminToken: string;
  let analistaFebrabanToken: string;
  let capturedAuthHeader = '';

  const fastMockRenderer: VideoRendererProvider = {
    async renderMonthlyVideo({ compositionProps }) {
      const fakeMp4 = Buffer.from(
        `MP4_${compositionProps.clientName}_AVATAR_${compositionProps.avatarMode ?? 'NONE'}`,
        'utf8',
      );
      const durationSec = compositionProps.scenes.reduce((acc, s) => acc + s.durationSec, 0);
      return {
        mp4Buffer: fakeMp4,
        durationSec,
        resolution: '1920x1080',
        fps: 30,
      };
    },
  };

  const mockConnectorFetcher: ConnectorHttpFetcher = async ({ headers, endpointUrl }) => {
    capturedAuthHeader = headers['Authorization'] ?? '';
    return {
      sourceLabel: endpointUrl,
      rawStatus: 'JSON_200',
      items: [
        {
          indicatorKey: 'volume_mencoes',
          label: 'Volume de menções API',
          valueText: '2.850',
          numericValue: 2850,
          deltaText: '+14%',
          category: 'MIDIA',
          period: 'Outubro 2026',
        },
        {
          indicatorKey: 'sentimento_positivo',
          label: 'Sentimento positivo API',
          valueText: '38%',
          numericValue: 38,
          category: 'SENTIMENTO',
          period: 'Outubro 2026',
        },
      ],
    };
  };

  beforeAll(async () => {
    process.env.TEST_CLIENT_API_TOKEN = 'secret-token-from-env-only';
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lagos-etapa5-'));
    const cfg = loadConfig({
      localS3Dir: path.join(tmpDir, 's3'),
      localDriveOutboxDir: path.join(tmpDir, 'drive'),
    });
    dbHandle = await createDatabase({ pgliteDataDir: 'memory://' });
    seeded = await runSeed(dbHandle.db, cfg.defaultDriveExportFolderId);
    const built = await buildApp(dbHandle.db, cfg, {
      renderer: fastMockRenderer,
      connectorFetcher: mockConnectorFetcher,
    });
    app = built.app;
    renderQueue = built.renderQueue;

    adminToken = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'admin@lagos.studio', password: 'Senha@123' },
      })
    ).json().token;

    analistaFebrabanToken = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'mariana.analista@lagos.studio', password: 'Senha@123' },
      })
    ).json().token;
  });

  afterAll(async () => {
    delete process.env.TEST_CLIENT_API_TOKEN;
    await app.close();
    await dbHandle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('bloqueia avatar cartoon em clientes e bloqueia entrega para pasta de cliente mesmo quando gerado em uso interno (RF-P06a)', async () => {
    // 1. Projeto de cliente (FEBRABAN) não pode habilitar nem renderizar avatar cartoon
    const febrabanCfgRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.febrabanProjectId}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const febrabanCfg = febrabanCfgRes.json().config;

    const enableCartoonOnClient = await app.inject({
      method: 'PUT',
      url: `/api/projects/${seeded.febrabanProjectId}/config`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        brandKit: febrabanCfg.brandKitJson,
        enabledPeriodicities: febrabanCfg.enabledPeriodicities,
        defaultPeriodicity: febrabanCfg.defaultPeriodicity,
        allowedStyles: febrabanCfg.allowedStyles,
        defaultStyle: febrabanCfg.defaultStyle,
        allowedFormats: febrabanCfg.allowedFormats,
        defaultFormat: febrabanCfg.defaultFormat,
        defaultAspectRatio: febrabanCfg.defaultAspectRatio,
        voiceConfig: febrabanCfg.voiceConfigJson,
        validationRules: febrabanCfg.validationRulesJson,
        avatarEnabled: true,
        allowInternalCartoonAvatar: true,
        allowHeygenRealistic: false,
        incompletePeriodPolicy: febrabanCfg.incompletePeriodPolicy,
      },
    });
    expect(enableCartoonOnClient.statusCode).toBe(403);
    expect(enableCartoonOnClient.json().code).toBe('INTERNAL_AVATAR_FORBIDDEN_FOR_CLIENT');

    // 2. No Institucional Lagos (interno), avatar cartoon é permitido internamente,
    //    mas NUNCA pode ser movido/entregue para pasta de cliente!
    const lagosProdRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.lagosInternalProjectId}/productions`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        title: 'Lagos Interno · Apresentador Cartoon',
        periodicity: 'MONTHLY',
        outputFormat: 'VIDEO',
        referencePeriod: 'Setembro 2026',
      },
    });
    expect(lagosProdRes.statusCode).toBe(201);
    const lagosProdId = lagosProdRes.json().production.id as string;

    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.lagosInternalProjectId}/productions/${lagosProdId}/load-sample-pdf`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.lagosInternalProjectId}/productions/${lagosProdId}/generate-script`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.lagosInternalProjectId}/productions/${lagosProdId}/approve-script`,
      headers: { authorization: `Bearer ${adminToken}` },
    });

    const renderRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.lagosInternalProjectId}/productions/${lagosProdId}/render`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        voiceId: 'EXAVITQu4vr4xnSDxMaL',
        visualStyle: 'MINIMALISTA',
        outputFormat: 'VIDEO',
        autoDucking: true,
        avatarMode: 'CARTOON_ANIME',
      },
    });
    expect(renderRes.statusCode).toBe(202);
    const renderJobId = renderRes.json().renderJob.id as string;
    await renderQueue.waitForIdle();

    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.lagosInternalProjectId}/productions/${lagosProdId}/approve-final-video`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        renderJobId,
        checklist: { audioReviewed: true, dataVerified: true, brandVerified: true },
      },
    });

    // Exportação interna permitida
    const internalExportRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.lagosInternalProjectId}/productions/${lagosProdId}/export`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(internalExportRes.statusCode).toBe(201);

    // Tentativa de mover vídeo com avatar cartoon para pasta de cliente DEVE ser bloqueada! (RF-P06a)
    const blockedDeliveryRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.lagosInternalProjectId}/productions/${lagosProdId}/deliver-to-client`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        targetClientFolderId: '1rYFSFPt4XuXilEwFgnQ_Rj764SGfy0fe',
      },
    });
    expect(blockedDeliveryRes.statusCode).toBe(403);
    expect(blockedDeliveryRes.json().code).toBe('INTERNAL_AVATAR_FORBIDDEN_FOR_CLIENT');
  });

  it('habilita Avatar Realista HeyGen (RF-P06b), registra custos (AI_LLM, ElevenLabs, HeyGen, Render) e compara versões (RF-V06)', async () => {
    const cfgRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.febrabanProjectId}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const cfg = cfgRes.json().config;

    const updateRes = await app.inject({
      method: 'PUT',
      url: `/api/projects/${seeded.febrabanProjectId}/config`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        brandKit: cfg.brandKitJson,
        enabledPeriodicities: cfg.enabledPeriodicities,
        defaultPeriodicity: cfg.defaultPeriodicity,
        allowedStyles: cfg.allowedStyles,
        defaultStyle: cfg.defaultStyle,
        allowedFormats: cfg.allowedFormats,
        defaultFormat: cfg.defaultFormat,
        defaultAspectRatio: cfg.defaultAspectRatio,
        voiceConfig: cfg.voiceConfigJson,
        validationRules: cfg.validationRulesJson,
        avatarEnabled: true,
        allowInternalCartoonAvatar: false,
        allowHeygenRealistic: true,
        heygenAvatarId: 'Cassio_GenZ_PTBR',
        incompletePeriodPolicy: cfg.incompletePeriodPolicy,
      },
    });
    expect(updateRes.statusCode).toBe(200);

    const prodRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions`,
      headers: { authorization: `Bearer ${analistaFebrabanToken}` },
      payload: {
        title: 'FEBRABAN HeyGen + Diff + Custos',
        periodicity: 'MONTHLY',
        outputFormat: 'VIDEO',
        referencePeriod: 'Outubro 2026',
      },
    });
    const prodId = prodRes.json().production.id as string;

    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${prodId}/load-sample-pdf`,
      headers: { authorization: `Bearer ${analistaFebrabanToken}` },
    });

    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${prodId}/generate-script`,
      headers: { authorization: `Bearer ${analistaFebrabanToken}` },
    });

    // v2 via prompt edit
    const editRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${prodId}/prompt-edit`,
      headers: { authorization: `Bearer ${analistaFebrabanToken}` },
      payload: {
        prompt: 'Deixe a abertura mais direta para o resumo executivo.',
        targetSceneNumber: 1,
      },
    });
    expect(editRes.statusCode).toBe(201);

    // RF-V06: Comparação entre versão 1 e versão 2
    const compareRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${prodId}/scripts/compare?from=1&to=2`,
      headers: { authorization: `Bearer ${analistaFebrabanToken}` },
    });
    expect(compareRes.statusCode).toBe(200);
    const comparison = compareRes.json().comparison;
    expect(comparison.fromVersionNumber).toBe(1);
    expect(comparison.toVersionNumber).toBe(2);
    expect(comparison.changedScenesCount).toBeGreaterThanOrEqual(1);

    // Aprovar roteiro (admin) e renderizar com HeyGen
    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${prodId}/approve-script`,
      headers: { authorization: `Bearer ${adminToken}` },
    });

    const hgRenderRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${prodId}/render`,
      headers: { authorization: `Bearer ${analistaFebrabanToken}` },
      payload: {
        voiceId: 'EXAVITQu4vr4xnSDxMaL',
        visualStyle: 'INSTITUCIONAL',
        outputFormat: 'VIDEO',
        autoDucking: true,
        avatarMode: 'HEYGEN_REALISTIC',
      },
    });
    expect(hgRenderRes.statusCode).toBe(202);
    await renderQueue.waitForIdle();

    // RF-O04 / RNF-07: Verificar painel de custos por projeto
    const costsRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.febrabanProjectId}/costs?productionId=${prodId}`,
      headers: { authorization: `Bearer ${analistaFebrabanToken}` },
    });
    expect(costsRes.statusCode).toBe(200);
    const costs = costsRes.json();
    expect(costs.grandTotalUsd).toBeGreaterThan(0);
    expect(costs.byProvider.AI_LLM.entriesCount).toBeGreaterThanOrEqual(2);
    expect(costs.byProvider.ELEVENLABS.entriesCount).toBeGreaterThanOrEqual(1);
    expect(costs.byProvider.HEYGEN.entriesCount).toBeGreaterThanOrEqual(1);
    expect(costs.byProvider.RENDERING.entriesCount).toBeGreaterThanOrEqual(1);

    // Analista da FEBRABAN NÃO pode acessar custos de Sergipe (isolamento RLS)
    const forbiddenCosts = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.sergipeProjectId}/costs`,
      headers: { authorization: `Bearer ${analistaFebrabanToken}` },
    });
    expect(forbiddenCosts.statusCode).toBe(403);
  });

  it('integra conector de API externo com segredo em env var (RF-D02/D03), agendamentos e produção em lote', async () => {
    const connRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/connectors`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name: 'API Indicadores Bancários',
        connectorType: 'REST_JSON',
        endpointUrl: 'https://api.exemplo.lagos/v1/indicadores',
        authType: 'BEARER_ENV',
        authEnvVar: 'TEST_CLIENT_API_TOKEN',
        autoImportEnabled: true,
        cronExpression: '0 7 * * 1',
      },
    });
    expect(connRes.statusCode).toBe(201);
    const connector = connRes.json().connector;
    expect(connector.authEnvVar).toBe('TEST_CLIENT_API_TOKEN');
    // Segredo bruto nunca aparece no payload persistido
    expect(JSON.stringify(connector)).not.toContain('secret-token-from-env-only');

    const syncRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/connectors/${connector.id}/sync`,
      headers: { authorization: `Bearer ${analistaFebrabanToken}` },
      payload: {},
    });
    expect(syncRes.statusCode).toBe(201);
    expect(syncRes.json().importedCount).toBe(2);
    expect(capturedAuthHeader).toBe('Bearer secret-token-from-env-only');

    // Agendamento recorrente
    const schedRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/schedules`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name: 'Semanal Automático Segunda-feira',
        periodicity: 'WEEKLY',
        outputFormat: 'VIDEO',
        visualStyle: 'INSTITUCIONAL',
        cronExpression: '0 8 * * 1',
        connectorId: connector.id,
      },
    });
    expect(schedRes.statusCode).toBe(201);
    const scheduleId = schedRes.json().schedule.id as string;

    const triggerRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/schedules/${scheduleId}/trigger`,
      headers: { authorization: `Bearer ${analistaFebrabanToken}` },
    });
    expect(triggerRes.statusCode).toBe(201);
    expect(triggerRes.json().production.periodicity).toBe('WEEKLY');

    // Produção em lote multi-formato
    const batchRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/batches`,
      headers: { authorization: `Bearer ${analistaFebrabanToken}` },
      payload: {
        name: 'Pacote Outubro Multi-Formato',
        items: [
          {
            title: 'Outubro · Vídeo Executivo',
            periodicity: 'MONTHLY',
            outputFormat: 'VIDEO',
            referencePeriod: 'Outubro 2026',
          },
          {
            title: 'Outubro · Post Redes',
            periodicity: 'MONTHLY',
            outputFormat: 'POST',
            referencePeriod: 'Outubro 2026',
          },
          {
            title: 'Outubro · Áudio Resumo',
            periodicity: 'MONTHLY',
            outputFormat: 'AUDIO',
            referencePeriod: 'Outubro 2026',
          },
        ],
      },
    });
    expect(batchRes.statusCode).toBe(201);
    expect(batchRes.json().batch.totalItems).toBe(3);
    expect(batchRes.json().batch.status).toBe('COMPLETED');
  });
});
