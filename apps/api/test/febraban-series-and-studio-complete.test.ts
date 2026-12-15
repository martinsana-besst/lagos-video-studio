import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyPtBrPronunciation } from '@lagos/shared';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DatabaseHandle } from '../src/db/client.js';
import { OFFICIAL_LAGOS_TEAM, runSeed, type SeededContext } from '../src/db/seed.js';
import {
  SimulatorVideoRendererProvider,
  type VideoRendererProvider,
} from '../src/providers/renderer.provider.js';
import { runProjectValidationRules } from '../src/services/validation.service.js';

describe('Requisitos Completos FEBRABAN v1.2 + LAGOS Studio', () => {
  let tmpDir: string;
  let dbHandle: DatabaseHandle;
  let seeded: SeededContext;
  let app: Awaited<ReturnType<typeof buildApp>>['app'];
  let renderQueue: Awaited<ReturnType<typeof buildApp>>['renderQueue'];
  let adminToken: string;
  let analistaToken: string;
  let aprovadorToken: string;

  const fastMockRenderer: VideoRendererProvider = {
    async renderMonthlyVideo({ compositionProps }) {
      const ratio = compositionProps.aspectRatio ?? '16:9';
      const resolution =
        ratio === '9:16' ? '1080x1920' : ratio === '1:1' ? '1080x1080' : '1920x1080';
      const durationSec = compositionProps.scenes.reduce((acc, s) => acc + s.durationSec, 0);
      return {
        mp4Buffer: Buffer.from(
          `MP4_${compositionProps.clientName}_${ratio}_${compositionProps.renderVersion ?? 'VERSION_A'}`,
          'utf8',
        ),
        durationSec,
        resolution,
        fps: 30,
      };
    },
  };

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lagos-complete-'));
    const cfg = loadConfig({
      localS3Dir: path.join(tmpDir, 's3'),
      localDriveOutboxDir: path.join(tmpDir, 'drive'),
    });
    dbHandle = await createDatabase({ pgliteDataDir: 'memory://' });
    seeded = await runSeed(dbHandle.db, cfg.defaultDriveExportFolderId);
    const built = await buildApp(dbHandle.db, cfg, { renderer: fastMockRenderer });
    app = built.app;
    renderQueue = built.renderQueue;

    adminToken = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'admin@lagos.studio', password: 'Senha@123' },
      })
    ).json().token;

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
  });

  afterAll(async () => {
    await app.close();
    await dbHandle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('aplica dicionário de pronúncia PT-BR (NSS, SoV, p.p., %) sem alterar números', () => {
    const spoken = applyPtBrPronunciation('O NSS subiu 4,2 p.p. e o SoV fechou em 38,5% na FEBRABAN.');
    expect(spoken).toContain('êne ésse ésse');
    expect(spoken).toContain('4,2 pontos percentuais');
    expect(spoken).toContain('share of voice');
    expect(spoken).toContain('38,5 por cento');
    expect(spoken).toContain('Febraban');
  });

  it('executa todas as regras de validação FEBRABAN RF-02 (99-101%, alertas, mídia offline e bases separadas)', () => {
    const mkInd = (key: string, num: number, category = 'KPI', sentimentBase: string | null = null) =>
      ({
        id: '00000000-0000-0000-0000-000000000001',
        projectId: seeded.febrabanProjectId,
        productionId: '00000000-0000-0000-0000-000000000002',
        sourceDocumentId: null,
        spreadsheetImportId: null,
        sourceKind: 'PDF',
        sourceSheetName: null,
        sourceRowNumber: null,
        wasFormulaCalculated: false,
        indicatorKey: key,
        label: key,
        valueText: String(num),
        numericValue: num,
        unit: null,
        deltaText: null,
        category,
        sourcePage: 1,
        sourceExcerpt: 'Fonte auditada',
        sentimentBase,
        isLocked: true,
        createdAt: new Date(),
      }) as const;

    const rules = [
      { code: 'SENTIMENT_SUM_100' as const, label: 'Sentimento 99-101%', enabled: true, severity: 'BLOCKING' as const },
      { code: 'ALERTS_VILAIN_LTE_FEBRABAN' as const, label: 'Vilain <= FEBRABAN', enabled: true, severity: 'BLOCKING' as const },
      { code: 'ALERTS_FEBRABAN_LTE_TOTAL' as const, label: 'FEBRABAN <= Total', enabled: true, severity: 'BLOCKING' as const },
      { code: 'OFFLINE_MEDIA_SUM_MATCH' as const, label: 'Offline sum', enabled: true, severity: 'BLOCKING' as const },
      { code: 'SEPARATE_SENTIMENT_BASES' as const, label: 'Bases separadas', enabled: true, severity: 'BLOCKING' as const },
    ];

    const validRun = runProjectValidationRules({
      rules,
      referencePeriod: 'Outubro 2026',
      indicators: [
        mkInd('sentiment_positive', 29.5, 'SENTIMENT', 'TOTAL_MENTIONS'),
        mkInd('sentiment_neutral', 60, 'SENTIMENT', 'TOTAL_MENTIONS'),
        mkInd('sentiment_negative', 10, 'SENTIMENT', 'TOTAL_MENTIONS'), // 99.5% -> within 99-101%
        mkInd('alerts_leandro_vilain', 3, 'ALERT'),
        mkInd('alerts_febraban', 8, 'ALERT'),
        mkInd('alerts_total', 15, 'ALERT'),
        mkInd('offline_radio', 10, 'CHANNEL'),
        mkInd('offline_tv', 14, 'CHANNEL'),
        mkInd('offline_print', 8, 'CHANNEL'),
        mkInd('offline_total', 32, 'CHANNEL'),
      ],
    });
    expect(validRun.overallPassed).toBe(true);

    const invalidRun = runProjectValidationRules({
      rules,
      referencePeriod: 'Outubro 2026',
      indicators: [
        mkInd('sentiment_positive', 20, 'SENTIMENT', 'TOTAL_MENTIONS'),
        mkInd('sentiment_neutral', 50, 'SENTIMENT', 'TOTAL_MENTIONS'),
        mkInd('sentiment_negative', 10, 'SENTIMENT', 'TOTAL_MENTIONS'), // 80% -> fail
        mkInd('alerts_leandro_vilain', 12, 'ALERT'), // > febraban(8) -> fail
        mkInd('alerts_febraban', 8, 'ALERT'),
        mkInd('alerts_total', 6, 'ALERT'), // febraban(8) > total(6) -> fail
        mkInd('offline_radio', 5, 'CHANNEL'),
        mkInd('offline_tv', 5, 'CHANNEL'),
        mkInd('offline_print', 5, 'CHANNEL'),
        mkInd('offline_total', 30, 'CHANNEL'), // 15 != 30 -> fail
      ],
    });
    expect(invalidRun.overallPassed).toBe(false);
    expect(invalidRun.checks.filter((c) => c.status === 'FAILED').length).toBe(5);
  });

  it('permite edição direta de cenas/duração (RF-R04/RF-V02) preservando travas e gera pacote modular de 5 vídeos até aprovação em lote (RF-04..RF-08)', async () => {
    const prodRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        title: 'A Semana da FEBRABAN · Ciclo 44',
        periodicity: 'WEEKLY',
        outputFormat: 'VIDEO',
        referencePeriod: 'Semana 44 · Outubro 2026',
      },
    });
    expect(prodRes.statusCode).toBe(201);
    const baseProdId = prodRes.json().production.id as string;

    // Upload PDF dia 1 para extrair e validar base
    const pdfRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${baseProdId}/load-sample-pdf`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    expect(pdfRes.statusCode).toBe(201);

    // Gerar roteiro v1 (com justificativa de período incompleto se semanal)
    const genRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${baseProdId}/generate-script`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: { confirmIncomplete: true, justification: 'Base consolidada para validação do pacote' },
    });
    expect(genRes.statusCode).toBe(201);
    const v1 = genRes.json().scriptVersion;

    // Edição direta de cenas e duração liberada para o analista (preservando travas na fonte)
    const editedScenes = v1.scenesJson.map((s: any, idx: number) =>
      idx === 0 ? { ...s, onScreenTitle: 'Título Editado Manualmente', durationSec: 12 } : s,
    );
    const manualEditRes = await app.inject({
      method: 'PUT',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${baseProdId}/scripts/manual-edit`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        scenes: editedScenes,
        changeSummary: 'Ajuste direto de título e duração da capa',
      },
    });
    expect(manualEditRes.statusCode).toBe(201);
    const v2 = manualEditRes.json().scriptVersion;
    expect(v2.versionNumber).toBe(2);
    expect(v2.origin).toBe('MANUAL_EDIT');
    expect(v2.scenesJson[0].onScreenTitle).toBe('Título Editado Manualmente');
    expect(v2.scenesJson[1].lockedIndicators[0].valueText).toBe('1.240');

    // Aprovador não pode limpar roteiro; Analista pode limpar e regenerar
    const clearForbidden = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${baseProdId}/scripts`,
      headers: { authorization: `Bearer ${aprovadorToken}` },
    });
    expect(clearForbidden.statusCode).toBe(403);

    const clearRes = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${baseProdId}/scripts`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    expect(clearRes.statusCode).toBe(200);
    expect(clearRes.json().cleared).toBe(true);

    // Regenera v1 para continuar o fluxo da série modular
    const regenRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${baseProdId}/generate-script`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: { confirmIncomplete: true, justification: 'Base consolidada após limpeza de roteiro' },
    });
    expect(regenRes.statusCode).toBe(201);

    // Gerar pacote modular de 5 vídeos (RF-04 / RF-R03)
    const seriesRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${baseProdId}/generate-series`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {},
    });
    expect(seriesRes.statusCode).toBe(201);
    const { seriesGroupId, productions: seriesProds } = seriesRes.json();
    expect(seriesProds.length).toBe(5);

    // Aprovar todos os 5 roteiros (RF-05)
    const approveScriptsRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/series/${seriesGroupId}/approve-all-scripts`,
      headers: { authorization: `Bearer ${aprovadorToken}` },
    });
    expect(approveScriptsRes.statusCode).toBe(200);
    expect(approveScriptsRes.json().approvedProductionIds.length).toBe(5);

    // Renderizar os 5 vídeos em lote em proporção 9:16 (RF-E02) + Versão A (Onda de áudio)
    const renderAllRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/series/${seriesGroupId}/render-all`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        voiceId: 'EXAVITQu4vr4xnSDxMaL',
        visualStyle: 'INSTITUCIONAL',
        outputFormat: 'VIDEO',
        aspectRatio: '9:16',
        renderVersion: 'VERSION_A_PPT_VOICE',
        lightPresenceMode: 'AUDIO_WAVE',
        autoDucking: true,
        avatarMode: 'NONE',
      },
    });
    expect(renderAllRes.statusCode).toBe(202);
    await renderQueue.waitForIdle();

    // Verificar fila global de produção (RF-O05)
    const queueRes = await app.inject({
      method: 'GET',
      url: '/api/render-queue',
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    expect(queueRes.statusCode).toBe(200);
    const jobs = queueRes.json().renderJobs as Array<{ status: string; resolution: string; aspectRatio: string }>;
    expect(jobs.length).toBeGreaterThanOrEqual(5);
    expect(jobs[0].status).toBe('COMPLETED');
    expect(jobs[0].resolution).toBe('1080x1920');
    expect(jobs[0].aspectRatio).toBe('9:16');

    // Aprovação final em lote dos 5 vídeos (RF-08)
    const batchApproveRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/series/${seriesGroupId}/approve-batch`,
      headers: { authorization: `Bearer ${aprovadorToken}` },
      payload: {
        checklist: { audioReviewed: true, dataVerified: true, brandVerified: true },
      },
    });
    expect(batchApproveRes.statusCode).toBe(200);
    expect(batchApproveRes.json().approvedProductionIds.length).toBe(5);

    // Periodicidade ON_DEMAND no Lagos Interno
    const onDemandRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.lagosInternalProjectId}/productions`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        title: 'Comunicado Especial Sob Demanda',
        periodicity: 'ON_DEMAND',
        outputFormat: 'POST',
        referencePeriod: 'Novembro 2026',
      },
    });
    expect(onDemandRes.statusCode).toBe(201);

    // RF-N05 CLIENTE_VIEW: vê apenas produções FINAL_APPROVED / EXPORTED, bloqueado em outros projetos e bloqueado para edição
    const clienteToken = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'cliente.febraban@lagos.studio', password: 'Senha@123' },
      })
    ).json().token;

    const clientListRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.febrabanProjectId}/productions`,
      headers: { authorization: `Bearer ${clienteToken}` },
    });
    expect(clientListRes.statusCode).toBe(200);
    const clientProds = clientListRes.json().productions as Array<{ id: string; status: string }>;
    expect(clientProds.length).toBe(5);
    expect(clientProds.every((p) => p.status === 'FINAL_APPROVED' || p.status === 'EXPORTED')).toBe(true);
    expect(clientProds.some((p) => p.id === baseProdId)).toBe(false);

    const clientDraftDetail = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${baseProdId}`,
      headers: { authorization: `Bearer ${clienteToken}` },
    });
    expect(clientDraftDetail.statusCode).toBe(403);
    expect(clientDraftDetail.json().code).toBe('CLIENT_VIEW_ONLY_APPROVED');

    const clientSergipe = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.sergipeProjectId}/productions`,
      headers: { authorization: `Bearer ${clienteToken}` },
    });
    expect(clientSergipe.statusCode).toBe(403);

    // Desativar login direto do cliente bloqueia acesso (RF-N05)
    const curProjRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.febrabanProjectId}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const curCfg = curProjRes.json().config;
    const disableClientRes = await app.inject({
      method: 'PUT',
      url: `/api/projects/${seeded.febrabanProjectId}/config`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        brandKit: curCfg.brandKitJson,
        enabledPeriodicities: curCfg.enabledPeriodicities,
        defaultPeriodicity: curCfg.defaultPeriodicity,
        allowedStyles: curCfg.allowedStyles,
        defaultStyle: curCfg.defaultStyle,
        allowedFormats: curCfg.allowedFormats,
        defaultFormat: curCfg.defaultFormat,
        defaultAspectRatio: curCfg.defaultAspectRatio,
        voiceConfig: curCfg.voiceConfigJson,
        validationRules: curCfg.validationRulesJson,
        avatarEnabled: curCfg.avatarEnabled,
        allowInternalCartoonAvatar: curCfg.allowInternalCartoonAvatar,
        allowHeygenRealistic: curCfg.allowHeygenRealistic,
        editingMode: 'PROMPT_ONLY',
        ricModePaused: true,
        clientDirectLoginEnabled: false,
        incompletePeriodPolicy: curCfg.incompletePeriodPolicy,
      },
    });
    expect(disableClientRes.statusCode).toBe(200);

    const blockedClientLogin = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.febrabanProjectId}/productions`,
      headers: { authorization: `Bearer ${clienteToken}` },
    });
    expect(blockedClientLogin.statusCode).toBe(403);
    expect(blockedClientLogin.json().code).toBe('CLIENT_DIRECT_LOGIN_DISABLED');
  });

  it('gera MP4 simulado válido com dimensões exatas e co-branding no SimulatorVideoRendererProvider (Netlify)', async () => {
    const sim = new SimulatorVideoRendererProvider();
    const res = await sim.renderMonthlyVideo({
      compositionProps: {
        projectName: 'FEBRABAN',
        clientName: 'FEBRABAN',
        productionTitle: 'Teste Simulador',
        referencePeriod: 'Novembro 2026',
        visualStyle: 'INSTITUCIONAL',
        aspectRatio: '1:1',
        renderVersion: 'VERSION_A_PPT_VOICE',
        brandKit: {
          clientLogoText: 'FEBRABAN',
          primaryColor: '#111B73',
          secondaryColor: '#0F172A',
          accentColor: '#0EA5E9',
          backgroundColor: '#17258F',
          headingFont: 'Space Grotesk',
          bodyFont: 'Inter',
          footerText: 'FEBRABAN × Lagos',
          coBrandingEnforced: true,
        },
        scenes: [
          {
            sceneNumber: 1,
            sceneType: 'COVER',
            title: 'Capa',
            narrationText: 'Resumo executivo validado.',
            onScreenTitle: 'FEBRABAN',
            onScreenSubtitle: 'Novembro 2026',
            durationSec: 6,
            sourceCitation: 'PDF pág. 01',
            lockedIndicators: [],
            visualData: {},
          },
        ],
      },
      sceneAudioBuffers: [],
      autoDucking: true,
    });
    expect(res.resolution).toBe('1080x1080');
    expect(res.durationSec).toBe(6);
    expect(res.mp4Buffer.toString('ascii', 4, 8)).toBe('ftyp');
    expect(res.mp4Buffer.toString('utf8')).toContain('LAGOS');
  });

  it('cadastra os 13 integrantes oficiais da Lagos sem Dandara e garante acesso ADMIN_LAGOS completo nos 6 contextos', async () => {
    expect(OFFICIAL_LAGOS_TEAM.length).toBe(13);

    const adminUsersRes = await app.inject({
      method: 'GET',
      url: '/api/admin/users',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(adminUsersRes.statusCode).toBe(200);
    const activeUsers = adminUsersRes.json().users as Array<{
      name: string;
      email: string;
      globalRole: string;
      displayRole: string;
    }>;
    expect(activeUsers.some((u) => /dandara/i.test(u.name) || /dandara/i.test(u.email))).toBe(false);

    // Todos os 13 oficiais fazem login com sucesso
    for (const member of OFFICIAL_LAGOS_TEAM) {
      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: member.email, password: 'Senha@123' },
      });
      expect(loginRes.statusCode).toBe(200);
      const token = loginRes.json().token as string;

      // Todos possuem acesso aos 6 contextos
      const projRes = await app.inject({
        method: 'GET',
        url: '/api/projects',
        headers: { authorization: `Bearer ${token}` },
      });
      expect(projRes.statusCode).toBe(200);
      expect(projRes.json().projects.length).toBeGreaterThanOrEqual(6);

      if (member.tag === 'ADMIN_LAGOS') {
        expect(loginRes.json().user.globalRole).toBe('ADMIN_LAGOS');
        // Todos os 5 ADMIN_LAGOS podem configurar a pasta única do Drive
        const driveRes = await app.inject({
          method: 'PUT',
          url: '/api/system/settings',
          headers: { authorization: `Bearer ${token}` },
          payload: {
            driveExportFolderId: '1uOLoQ0__JO6i2RPfOChOneIePMkVWvm5',
            driveExportFolderName: 'Lagos · Pasta Raiz Oficial no Drive',
          },
        });
        expect(driveRes.statusCode).toBe(200);
      }
    }

    // Ítalo (GESTAO_PROJETOS) também configura a pasta única do Drive
    const italoLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'italo@lagos.studio', password: 'Senha@123' },
    });
    expect(italoLogin.json().user.globalRole).toBe('GESTAO_PROJETOS');
    const italoDrive = await app.inject({
      method: 'PUT',
      url: '/api/system/settings',
      headers: { authorization: `Bearer ${italoLogin.json().token}` },
      payload: {
        driveExportFolderId: '1uOLoQ0__JO6i2RPfOChOneIePMkVWvm5',
        driveExportFolderName: 'Lagos · Pasta Raiz Oficial no Drive',
      },
    });
    expect(italoDrive.statusCode).toBe(200);
  });
});
