import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assertExportSubfolderAllowedForAvatar,
  OFFICIAL_DRIVE_ROOT_FOLDER_ID,
  resolveClientDriveSubfolderName,
} from '@lagos/shared';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DatabaseHandle } from '../src/db/client.js';
import { projects } from '../src/db/schema.js';
import { runSeed, type SeededContext } from '../src/db/seed.js';
import { GoogleDriveRestAdapter } from '../src/providers/drive.provider.js';
import type { VideoRendererProvider } from '../src/providers/renderer.provider.js';
import type { TtsProvider } from '../src/providers/tts.provider.js';

interface FakeDriveEntry {
  id: string;
  name: string;
  parents: string[];
  mimeType: string;
  trashed: boolean;
  webViewLink: string;
}

describe('Fluxo Oficial Google Drive · Subpastas por Cliente e Travas de Segurança', () => {
  let tmpDir: string;
  let dbHandle: DatabaseHandle;
  let seeded: SeededContext;
  let app: Awaited<ReturnType<typeof buildApp>>['app'];
  let renderQueue: Awaited<ReturnType<typeof buildApp>>['renderQueue'];

  const driveFiles = new Map<string, FakeDriveEntry>();
  const driveApiCalls: Array<{ method: string; url: string; body?: string }> = [];
  let seqId = 1;

  const mockDriveFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method || 'GET').toUpperCase();
    const bodyStr = typeof init?.body === 'string' ? init.body : undefined;
    driveApiCalls.push({ method, url, body: bodyStr });

    // GET single file/folder check by cached ID
    const singleMatch = url.match(/\/drive\/v3\/files\/([^/?]+)\?/);
    if (method === 'GET' && singleMatch) {
      const id = decodeURIComponent(singleMatch[1]);
      const entry = driveFiles.get(id);
      if (!entry) {
        return new Response(JSON.stringify({ error: { code: 404 } }), { status: 404 });
      }
      return new Response(JSON.stringify(entry), { status: 200 });
    }

    // GET files.list query inside parent root folder
    if (method === 'GET' && url.includes('/drive/v3/files?q=')) {
      const parsedUrl = new URL(url);
      const q = parsedUrl.searchParams.get('q') || '';
      const parentMatch = q.match(/'([^']+)' in parents/);
      const parentId = parentMatch?.[1];
      const matches = Array.from(driveFiles.values()).filter(
        (f) =>
          !f.trashed &&
          f.mimeType === 'application/vnd.google-apps.folder' &&
          (!parentId || f.parents.includes(parentId)),
      );
      return new Response(JSON.stringify({ files: matches }), { status: 200 });
    }

    // POST files.create folder (exclude /upload/)
    if (method === 'POST' && url.includes('/drive/v3/files?') && !url.includes('/upload/')) {
      const payload = JSON.parse(bodyStr || '{}') as {
        name: string;
        mimeType: string;
        parents: string[];
      };
      const id = `gdrive_created_${seqId++}`;
      const entry: FakeDriveEntry = {
        id,
        name: payload.name,
        mimeType: payload.mimeType,
        parents: payload.parents,
        trashed: false,
        webViewLink: `https://drive.google.com/drive/folders/${id}`,
      };
      driveFiles.set(id, entry);
      return new Response(JSON.stringify(entry), { status: 200 });
    }

    // POST multipart upload inside resolved subfolder
    if (method === 'POST' && url.includes('/upload/drive/v3/files?')) {
      const rawBuf = Buffer.isBuffer(init?.body) ? init.body : Buffer.from(String(init?.body || ''));
      const rawText = rawBuf.toString('utf8');
      const jsonMatch = rawText.match(/\{"name":"([^"]+)","parents":\["([^"]+)"\]\}/);
      const fileName = jsonMatch?.[1] || `upload_${seqId}.mp4`;
      const parentId = jsonMatch?.[2] || OFFICIAL_DRIVE_ROOT_FOLDER_ID;
      const id = `gdrive_file_${seqId++}`;
      const entry: FakeDriveEntry = {
        id,
        name: fileName,
        mimeType: 'video/mp4',
        parents: [parentId],
        trashed: false,
        webViewLink: `https://drive.google.com/file/d/${id}/view`,
      };
      driveFiles.set(id, entry);
      return new Response(
        JSON.stringify({ id: entry.id, webViewLink: entry.webViewLink }),
        { status: 200 },
      );
    }

    return new Response(JSON.stringify({ error: 'unexpected_url' }), { status: 500 });
  };

  const deterministicTts: TtsProvider = {
    async synthesizeScene({ text }) {
      const wav = Buffer.alloc(48);
      wav.write('RIFF', 0);
      wav.write('WAVE', 8);
      return {
        audioBuffer: wav,
        contentType: 'audio/wav',
        extension: 'wav',
        durationSec: 4.0,
        wordTimestamps: text
          .split(/\s+/)
          .filter(Boolean)
          .map((w, i) => ({ word: w, startSec: i * 0.3, endSec: (i + 1) * 0.3 })),
        spokenText: text,
        providerName: 'local-wav-fallback',
      };
    },
  };

  const fastMockRenderer: VideoRendererProvider = {
    async renderMonthlyVideo({ compositionProps }) {
      return {
        mp4Buffer: Buffer.from(`MP4_${compositionProps.clientName}_LAGOS`, 'utf8'),
        durationSec: 20,
        resolution: '1920x1080',
        fps: 30,
      };
    },
  };

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lagos-drive-routing-'));

    // Pré-cadastra algumas subpastas já existentes dentro da raiz oficial, deixando Institucional Lagos e novos clientes ausentes para testar criação automática
    driveFiles.set('drive_sub_febraban', {
      id: 'drive_sub_febraban',
      name: 'FEBRABAN',
      parents: [OFFICIAL_DRIVE_ROOT_FOLDER_ID],
      mimeType: 'application/vnd.google-apps.folder',
      trashed: false,
      webViewLink: 'https://drive.google.com/drive/folders/drive_sub_febraban',
    });
    driveFiles.set('drive_sub_sergipe', {
      id: 'drive_sub_sergipe',
      name: 'GOV SERGIPE',
      parents: [OFFICIAL_DRIVE_ROOT_FOLDER_ID],
      mimeType: 'application/vnd.google-apps.folder',
      trashed: false,
      webViewLink: 'https://drive.google.com/drive/folders/drive_sub_sergipe',
    });

    const cfg = loadConfig({
      localS3Dir: path.join(tmpDir, 's3'),
      localDriveOutboxDir: path.join(tmpDir, 'drive'),
      defaultDriveExportFolderId: OFFICIAL_DRIVE_ROOT_FOLDER_ID,
    });
    dbHandle = await createDatabase({ pgliteDataDir: 'memory://' });
    seeded = await runSeed(dbHandle.db, cfg.defaultDriveExportFolderId);

    const driveAdapter = new GoogleDriveRestAdapter(
      '',
      cfg.localDriveOutboxDir,
      mockDriveFetch,
      async () => 'mock_oauth_token',
    );
    const built = await buildApp(dbHandle.db, cfg, {
      tts: deterministicTts,
      renderer: fastMockRenderer,
      drive: driveAdapter,
    });
    app = built.app;
    renderQueue = built.renderQueue;
  });

  afterAll(async () => {
    await app.close();
    await dbHandle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('mapeia exatamente as 6 subpastas oficiais e preserva nome de novos clientes', () => {
    expect(
      resolveClientDriveSubfolderName({ slug: 'febraban', clientName: 'FEBRABAN', isInternal: false }),
    ).toBe('FEBRABAN');
    expect(
      resolveClientDriveSubfolderName({ slug: 'cnseg', clientName: 'CNSEG', isInternal: false }),
    ).toBe('CNSEG');
    expect(
      resolveClientDriveSubfolderName({
        slug: 'gov-sergipe',
        clientName: 'Governo de Sergipe',
        isInternal: false,
      }),
    ).toBe('GOV SERGIPE');
    expect(
      resolveClientDriveSubfolderName({ slug: 'roadis', clientName: 'ROADIS', isInternal: false }),
    ).toBe('ROADIS');
    expect(
      resolveClientDriveSubfolderName({ slug: 'unico', clientName: 'ÚNICO', isInternal: false }),
    ).toBe('ÚNICO');
    expect(
      resolveClientDriveSubfolderName({
        slug: 'lagos-institucional',
        clientName: 'Lagos',
        isInternal: true,
      }),
    ).toBe('Institucional Lagos');
    expect(
      resolveClientDriveSubfolderName({
        slug: 'banco-horizonte',
        clientName: 'Banco Horizonte',
        isInternal: false,
      }),
    ).toBe('Banco Horizonte');

    expect(() =>
      assertExportSubfolderAllowedForAvatar({
        isInternalProject: false,
        avatarMode: 'CARTOON_ANIME',
        targetSubfolderName: 'FEBRABAN',
      }),
    ).toThrow(/Institucional Lagos/);
  });

  it('reutiliza subpasta FEBRABAN via files.list, cria automaticamente Institucional Lagos e novo cliente, e bloqueia cartoon externo / sem aprovação', async () => {
    const adminToken = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'admin@lagos.studio', password: 'Senha@123' },
      })
    ).json().token as string;
    const aprovadorToken = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'roberto.aprovador@lagos.studio', password: 'Senha@123' },
      })
    ).json().token as string;

    // 1. Criar e renderizar produção FEBRABAN (Exportação antes da aprovação DEVE falhar com 403)
    const febProdId = (
      await app.inject({
        method: 'POST',
        url: `/api/projects/${seeded.febrabanProjectId}/productions`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          title: 'Relatório Mensal',
          periodicity: 'MONTHLY',
          outputFormat: 'VIDEO',
          referencePeriod: 'Dezembro 2026',
        },
      })
    ).json().production.id as string;

    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${febProdId}/load-sample-pdf`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${febProdId}/generate-script`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${febProdId}/approve-script`,
      headers: { authorization: `Bearer ${aprovadorToken}` },
    });
    const febRenderId = (
      await app.inject({
        method: 'POST',
        url: `/api/projects/${seeded.febrabanProjectId}/productions/${febProdId}/render`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { voiceId: 'EXAVITQu4vr4xnSDxMaL', visualStyle: 'INSTITUCIONAL', avatarMode: 'NONE' },
      })
    ).json().renderJob.id as string;
    await renderQueue.waitForIdle();

    const blockedPreApproval = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${febProdId}/export`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(blockedPreApproval.statusCode).toBe(403);
    expect(blockedPreApproval.json().code).toBe('EXPORT_REQUIRES_FINAL_APPROVAL');

    // Aprovação final libera Exportação na subpasta FEBRABAN existente
    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${febProdId}/approve-final-video`,
      headers: { authorization: `Bearer ${aprovadorToken}` },
      payload: {
        renderJobId: febRenderId,
        checklist: { audioReviewed: true, dataVerified: true, brandVerified: true },
      },
    });

    const febExportRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${febProdId}/export`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(febExportRes.statusCode).toBe(201);
    const febExportBody = febExportRes.json();
    expect(febExportBody.exportRecord.driveFolderId).toBe('drive_sub_febraban');
    expect(febExportBody.exportRecord.driveWebViewLink).toContain('https://drive.google.com/file/d/');
    expect(febExportBody.driveRouting.subfolderName).toBe('FEBRABAN');
    expect(febExportBody.driveRouting.createdSubfolder).toBe(false);

    // Confirma query exata no files.list dentro de 1uOLoQ0__JO6i2RPfOChOneIePMkVWvm5
    const listQueryCall = driveApiCalls.find((c) => c.url.includes('/drive/v3/files?q='));
    expect(listQueryCall).toBeDefined();
    const decodedQuery = new URL(listQueryCall!.url).searchParams.get('q');
    expect(decodedQuery).toBe(
      `'${OFFICIAL_DRIVE_ROOT_FOLDER_ID}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    );

    // Verifica que resolvedDriveSubfolderId foi salvo no banco e reutilizado na próxima exportação
    const [febRow] = await dbHandle.db
      .select()
      .from(projects)
      .where(eq(projects.id, seeded.febrabanProjectId));
    expect(febRow.resolvedDriveSubfolderId).toBe('drive_sub_febraban');

    const febSecondExport = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${febProdId}/export`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(febSecondExport.statusCode).toBe(201);
    expect(driveApiCalls.some((c) => c.url.includes('/drive/v3/files/drive_sub_febraban'))).toBe(true);

    // 2. Institucional Lagos com Avatar Cartoon: cria subpasta "Institucional Lagos" automaticamente e exporta;
    // mas bloqueia qualquer entrega para pasta externa!
    const lagosProdId = (
      await app.inject({
        method: 'POST',
        url: `/api/projects/${seeded.lagosInternalProjectId}/productions`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          title: 'Boletim Cartoon Interno',
          periodicity: 'ON_DEMAND',
          outputFormat: 'VIDEO',
          referencePeriod: 'Dezembro 2026',
        },
      })
    ).json().production.id as string;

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
    const lagosRenderId = (
      await app.inject({
        method: 'POST',
        url: `/api/projects/${seeded.lagosInternalProjectId}/productions/${lagosProdId}/render`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          voiceId: 'EXAVITQu4vr4xnSDxMaL',
          visualStyle: 'MINIMALISTA',
          avatarMode: 'CARTOON_ANIME',
        },
      })
    ).json().renderJob.id as string;
    await renderQueue.waitForIdle();

    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.lagosInternalProjectId}/productions/${lagosProdId}/approve-final-video`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        renderJobId: lagosRenderId,
        checklist: { audioReviewed: true, dataVerified: true, brandVerified: true },
      },
    });

    const lagosExportRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.lagosInternalProjectId}/productions/${lagosProdId}/export`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(lagosExportRes.statusCode).toBe(201);
    const lagosExportBody = lagosExportRes.json();
    expect(lagosExportBody.driveRouting.subfolderName).toBe('Institucional Lagos');
    expect(lagosExportBody.driveRouting.createdSubfolder).toBe(true);
    expect(lagosExportBody.exportRecord.driveFolderId).toMatch(/^gdrive_created_/);

    const blockedExternalCartoon = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.lagosInternalProjectId}/productions/${lagosProdId}/deliver-to-client`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { targetClientFolderId: 'drive_sub_febraban' },
    });
    expect(blockedExternalCartoon.statusCode).toBe(403);
    expect(blockedExternalCartoon.json().code).toBe('INTERNAL_AVATAR_FORBIDDEN_FOR_CLIENT');

    // 3. Novo cliente cadastrado zero-code ("Banco Horizonte") cria subpasta automaticamente dentro da raiz
    const newClientRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        slug: 'banco-horizonte',
        name: 'Banco Horizonte',
        clientName: 'Banco Horizonte',
        status: 'ACTIVE',
      },
    });
    expect(newClientRes.statusCode).toBe(201);
    const newClientId = newClientRes.json().project.id as string;
    expect(newClientRes.json().project.driveSubfolderName).toBe('Banco Horizonte');

    const ncProdId = (
      await app.inject({
        method: 'POST',
        url: `/api/projects/${newClientId}/productions`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          title: 'Panorama Crédito',
          periodicity: 'MONTHLY',
          outputFormat: 'VIDEO',
          referencePeriod: 'Dezembro 2026',
        },
      })
    ).json().production.id as string;

    await app.inject({
      method: 'POST',
      url: `/api/projects/${newClientId}/productions/${ncProdId}/load-sample-pdf`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    await app.inject({
      method: 'POST',
      url: `/api/projects/${newClientId}/productions/${ncProdId}/generate-script`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    await app.inject({
      method: 'POST',
      url: `/api/projects/${newClientId}/productions/${ncProdId}/approve-script`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const ncRenderId = (
      await app.inject({
        method: 'POST',
        url: `/api/projects/${newClientId}/productions/${ncProdId}/render`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { voiceId: 'EXAVITQu4vr4xnSDxMaL', visualStyle: 'INSTITUCIONAL', avatarMode: 'NONE' },
      })
    ).json().renderJob.id as string;
    await renderQueue.waitForIdle();

    await app.inject({
      method: 'POST',
      url: `/api/projects/${newClientId}/productions/${ncProdId}/approve-final-video`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        renderJobId: ncRenderId,
        checklist: { audioReviewed: true, dataVerified: true, brandVerified: true },
      },
    });

    const ncExportRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${newClientId}/productions/${ncProdId}/export`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(ncExportRes.statusCode).toBe(201);
    const ncExportBody = ncExportRes.json();
    expect(ncExportBody.driveRouting.subfolderName).toBe('Banco Horizonte');
    expect(ncExportBody.driveRouting.createdSubfolder).toBe(true);

    const [ncRow] = await dbHandle.db
      .select()
      .from(projects)
      .where(eq(projects.id, newClientId));
    expect(ncRow.resolvedDriveSubfolderId).toBe(ncExportBody.driveRouting.subfolderId);
    expect(ncRow.clientDriveFolderId).toBe(ncExportBody.driveRouting.subfolderId);
  });
});
