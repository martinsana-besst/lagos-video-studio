import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DatabaseHandle } from '../src/db/client.js';
import { runSeed, type SeededContext } from '../src/db/seed.js';
import type { VideoRendererProvider } from '../src/providers/renderer.provider.js';

describe('Etapa 4: Onboarding zero-code, bibliotecas, CNSEG/ROADIS/ÚNICO, multi-formato e entrega ao cliente', () => {
  let tmpDir: string;
  let driveDir: string;
  let dbHandle: DatabaseHandle;
  let seeded: SeededContext;
  let app: Awaited<ReturnType<typeof buildApp>>['app'];
  let renderQueue: Awaited<ReturnType<typeof buildApp>>['renderQueue'];
  let adminToken: string;

  const fastMockRenderer: VideoRendererProvider = {
    async renderMonthlyVideo({ compositionProps }) {
      const fakeMp4 = Buffer.from(
        `MP4_COBRANDED_${compositionProps.clientName}_LAGOS_${compositionProps.outputFormat ?? 'VIDEO'}`,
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

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lagos-etapa4-'));
    driveDir = path.join(tmpDir, 'drive');
    const cfg = loadConfig({
      localS3Dir: path.join(tmpDir, 's3'),
      localDriveOutboxDir: driveDir,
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
  });

  afterAll(async () => {
    await app.close();
    await dbHandle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('pré-cadastra CNSEG, ROADIS e ÚNICO com status SETUP_PENDING e campos "A definir" editáveis', async () => {
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(listRes.statusCode).toBe(200);
    const list = listRes.json().projects as Array<{
      id: string;
      slug: string;
      status: string;
      clientDriveFolderId: string | null;
      pendingFieldsJson: string[];
    }>;

    const cnseg = list.find((p) => p.slug === 'cnseg');
    const roadis = list.find((p) => p.slug === 'roadis');
    const unico = list.find((p) => p.slug === 'unico');

    expect(cnseg).toBeDefined();
    expect(cnseg?.status).toBe('SETUP_PENDING');
    expect(cnseg?.clientDriveFolderId).toBe('1GBeQhbulnaOuzpqmYSdYo9rPety-YZzF');
    expect(cnseg?.pendingFieldsJson.length).toBeGreaterThan(0);

    expect(roadis?.status).toBe('SETUP_PENDING');
    expect(roadis?.clientDriveFolderId).toBe('1MagQMJiY17ZoUZGwAIzqY5uAOrFfw1yO');

    expect(unico?.status).toBe('SETUP_PENDING');
    expect(unico?.clientDriveFolderId).toBe('1W6Bc7EttGUwOB9bb5ZUYTteVeqo_tNR7');

    // Bloqueia criação de produção enquanto estiver em SETUP_PENDING ("A definir")
    const blockedProd = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.cnsegProjectId}/productions`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        title: 'CNSEG Teste Bloqueio',
        periodicity: 'MONTHLY',
        referencePeriod: 'Setembro 2026',
      },
    });
    expect(blockedProd.statusCode).toBe(422);
    expect(blockedProd.json().code).toBe('PROJECT_SETUP_PENDING');

    // Permite editar os campos "A definir" e ativar CNSEG via configuração sem código
    const activateRes = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${seeded.cnsegProjectId}/meta`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        status: 'ACTIVE',
        categoryLabel: 'SEGUROS & PREVIDÊNCIA',
        description: 'Requisitos validados com a equipe CNSEG',
        pendingFields: [],
      },
    });
    expect(activateRes.statusCode).toBe(200);
    expect(activateRes.json().project.status).toBe('ACTIVE');

    const unblockedProd = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.cnsegProjectId}/productions`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        title: 'CNSEG Mensal Ativo',
        periodicity: 'MONTHLY',
        referencePeriod: 'Setembro 2026',
      },
    });
    expect(unblockedProd.statusCode).toBe(201);
  });

  it('cria projeto zero-code via bibliotecas, gera todas as 5 saídas com identidade Lagos + Cliente e entrega na pasta do cliente', async () => {
    // 1. Cadastrar Brand Kit e Template reutilizáveis
    const brandRes = await app.inject({
      method: 'POST',
      url: '/api/libraries/brand-kits',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name: 'Kit Financeiro Custom',
        description: 'Kit institucional reutilizável',
        brandKit: {
          clientLogoText: 'CLIENTE NOVO',
          primaryColor: '#1E293B',
          secondaryColor: '#0F172A',
          accentColor: '#14B8A6',
          backgroundColor: '#090D16',
          headingFont: 'Space Grotesk',
          bodyFont: 'Inter',
          footerText: 'Lagos Co-Brand Kit',
          coBrandingEnforced: true,
        },
      },
    });
    expect(brandRes.statusCode).toBe(201);
    const brandKitId = brandRes.json().brandKit.id as string;

    const tplRes = await app.inject({
      method: 'POST',
      url: '/api/libraries/templates',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name: 'Template Multi-Saída',
        description: 'Suporta Vídeo, Motion, Post, Carrossel e Áudio',
        visualStyle: 'DOCUMENTAL',
        supportedFormats: ['VIDEO', 'MOTION', 'POST', 'CAROUSEL', 'AUDIO'],
        defaultScenesCount: 6,
      },
    });
    expect(tplRes.statusCode).toBe(201);
    const templateId = tplRes.json().template.id as string;

    // 2. Criar novo cliente/projeto sem tocar em código (RF-N04)
    const clientDriveFolderId = 'client-folder-acmelabs-01';
    const createProjRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        slug: 'acmelabs',
        name: 'Acme Labs',
        clientName: 'Acme Labs',
        description: 'Novo cliente zero-code com todos os formatos',
        isInternal: false,
        status: 'ACTIVE',
        clientDriveFolderId,
        brandKitId,
        templateId,
        allowedFormats: ['VIDEO', 'MOTION', 'POST', 'CAROUSEL', 'AUDIO'],
        allowedStyles: ['INSTITUCIONAL', 'DOCUMENTAL', 'MINIMALISTA'],
        defaultStyle: 'DOCUMENTAL',
        enabledPeriodicities: ['MONTHLY', 'WEEKLY'],
        defaultPeriodicity: 'MONTHLY',
      },
    });
    expect(createProjRes.statusCode).toBe(201);
    const newProjectId = createProjRes.json().project.id as string;

    // 3. Testar todos os 5 formatos: VIDEO, MOTION, POST, CAROUSEL, AUDIO
    const formats = ['VIDEO', 'MOTION', 'POST', 'CAROUSEL', 'AUDIO'] as const;
    let firstVideoProductionId = '';

    for (const fmt of formats) {
      const prodRes = await app.inject({
        method: 'POST',
        url: `/api/projects/${newProjectId}/productions`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          title: `Acme ${fmt} Setembro`,
          periodicity: 'MONTHLY',
          outputFormat: fmt,
          referencePeriod: 'Setembro 2026',
          selectedStyle: 'DOCUMENTAL',
        },
      });
      expect(prodRes.statusCode).toBe(201);
      const productionId = prodRes.json().production.id as string;
      if (fmt === 'VIDEO') firstVideoProductionId = productionId;

      await app.inject({
        method: 'POST',
        url: `/api/projects/${newProjectId}/productions/${productionId}/load-sample-pdf`,
        headers: { authorization: `Bearer ${adminToken}` },
      });

      const genRes = await app.inject({
        method: 'POST',
        url: `/api/projects/${newProjectId}/productions/${productionId}/generate-script`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(genRes.statusCode).toBe(201);

      const approveScriptRes = await app.inject({
        method: 'POST',
        url: `/api/projects/${newProjectId}/productions/${productionId}/approve-script`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(approveScriptRes.statusCode).toBe(200);

      const renderRes = await app.inject({
        method: 'POST',
        url: `/api/projects/${newProjectId}/productions/${productionId}/render`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          voiceId: 'EXAVITQu4vr4xnSDxMaL',
          visualStyle: 'DOCUMENTAL',
          outputFormat: fmt,
          autoDucking: true,
          avatarMode: 'NONE',
        },
      });
      expect(renderRes.statusCode).toBe(202);
      const renderJobId = renderRes.json().renderJob.id as string;
      await renderQueue.waitForIdle();

      const detailRes = await app.inject({
        method: 'GET',
        url: `/api/projects/${newProjectId}/productions/${productionId}`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      const rj = detailRes.json().renderJobs.find((j: { id: string }) => j.id === renderJobId);
      expect(rj.status).toBe('COMPLETED');
      expect(rj.dualBrandingApplied).toBe(true);
      expect(rj.outputArtifactManifestJson.coBrandingEnforced).toBe(true);
      expect(rj.outputArtifactManifestJson.clientName).toBe('Acme Labs');
      expect(rj.outputArtifactManifestJson.lagosBrandName).toBe('LAGOS');

      // Verificar conteúdo do preview confirma identidade Cliente + Lagos
      const previewRes = await app.inject({
        method: 'GET',
        url: `/api/projects/${newProjectId}/productions/${productionId}/preview-video`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(previewRes.statusCode).toBe(200);
      const payloadText = previewRes.body;
      expect(payloadText).toContain('Acme Labs');
      expect(payloadText.toUpperCase()).toContain('LAGOS');

      // Aprovar final e Exportar para pasta única do Drive (RF-E03/E04)
      const finalApproveRes = await app.inject({
        method: 'POST',
        url: `/api/projects/${newProjectId}/productions/${productionId}/approve-final-video`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          renderJobId,
          checklist: { audioReviewed: true, dataVerified: true, brandVerified: true },
        },
      });
      expect(finalApproveRes.statusCode).toBe(200);

      const exportRes = await app.inject({
        method: 'POST',
        url: `/api/projects/${newProjectId}/productions/${productionId}/export`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(exportRes.statusCode).toBe(201);
      const exp = exportRes.json().exportRecord;
      expect(exp.outputFormat).toBe(fmt);
      expect(exp.deliveryStatus).toBe('IN_COMPANY_FOLDER');

      const manifestPath = path.join(driveDir, exp.driveFolderId, `${exp.exportedFilename}.manifest.json`);
      expect(fs.existsSync(manifestPath)).toBe(true);
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      expect(manifest.coBrandingEnforced).toBe(true);
      expect(manifest.clientName).toBe('Acme Labs');
    }

    // 4. Fluxo de entrega ao cliente (RF-E06 a RF-E08): mover da pasta única -> pasta do cliente
    const deliverRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${newProjectId}/productions/${firstVideoProductionId}/deliver-to-client`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        recipientEmail: 'contato@acmelabs.com',
        notes: 'Entrega validada do relatório mensal',
      },
    });
    expect(deliverRes.statusCode).toBe(200);
    const delivered = deliverRes.json().exportRecord;
    expect(delivered.deliveryStatus).toBe('DELIVERED_TO_CLIENT');
    expect(delivered.clientDriveFolderId).toBe(clientDriveFolderId);
    expect(delivered.clientShareLink).toContain(clientDriveFolderId);

    // Arquivo físico movido/entregue na pasta do cliente dentro do outbox local
    const deliveredPath = path.join(driveDir, clientDriveFolderId, delivered.exportedFilename);
    expect(fs.existsSync(deliveredPath)).toBe(true);
  });
});
