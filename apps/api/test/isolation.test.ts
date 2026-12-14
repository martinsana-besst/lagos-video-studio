import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DatabaseHandle } from '../src/db/client.js';
import { withProjectContext } from '../src/db/rls.js';
import { productions } from '../src/db/schema.js';
import { runSeed, type SeededContext } from '../src/db/seed.js';
import { generateSampleFebrabanMonthlyPdf } from '../src/providers/pdf.provider.js';

describe('Isolamento estrito entre projetos (RNF-01 + PostgreSQL RLS + S3)', () => {
  let tmpDir: string;
  let dbHandle: DatabaseHandle;
  let seeded: SeededContext;
  let app: Awaited<ReturnType<typeof buildApp>>['app'];

  let marianaToken: string;
  let lucasToken: string;
  let febrabanProdId: string;
  let febrabanPdfStorageKey: string;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lagos-iso-'));
    const cfg = loadConfig({
      localS3Dir: path.join(tmpDir, 's3'),
      localDriveOutboxDir: path.join(tmpDir, 'drive'),
    });
    dbHandle = await createDatabase({ pgliteDataDir: 'memory://' });
    seeded = await runSeed(dbHandle.db, cfg.defaultDriveExportFolderId);
    const built = await buildApp(dbHandle.db, cfg);
    app = built.app;

    const marianaLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'mariana.analista@lagos.studio', password: 'Senha@123' },
    });
    marianaToken = marianaLogin.json().token;

    const lucasLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'lucas.interno@lagos.studio', password: 'Senha@123' },
    });
    lucasToken = lucasLogin.json().token;

    const prodRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions`,
      headers: { authorization: `Bearer ${marianaToken}` },
      payload: {
        title: 'Mensal FEBRABAN Confidencial',
        periodicity: 'MONTHLY',
        referencePeriod: 'Setembro 2026',
      },
    });
    febrabanProdId = prodRes.json().production.id;

    const uploadRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${febrabanProdId}/load-sample-pdf`,
      headers: { authorization: `Bearer ${marianaToken}` },
    });
    febrabanPdfStorageKey = uploadRes.json().document.storageKey;
  });

  afterAll(async () => {
    await app.close();
    await dbHandle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('lista apenas projetos autorizados no seletor de contextos para cada usuário', async () => {
    const marianaProjects = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { authorization: `Bearer ${marianaToken}` },
    });
    expect(marianaProjects.statusCode).toBe(200);
    const mIds = marianaProjects.json().projects.map((p: { id: string }) => p.id);
    expect(mIds).toContain(seeded.febrabanProjectId);
    expect(mIds).not.toContain(seeded.lagosInternalProjectId);

    const lucasProjects = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { authorization: `Bearer ${lucasToken}` },
    });
    expect(lucasProjects.statusCode).toBe(200);
    const lIds = lucasProjects.json().projects.map((p: { id: string }) => p.id);
    expect(lIds).toContain(seeded.lagosInternalProjectId);
    expect(lIds).not.toContain(seeded.febrabanProjectId);
  });

  it('bloqueia com 403 qualquer tentativa de usuário da Lagos Interna acessar dados, PDFs ou ações da FEBRABAN', async () => {
    const attempts = [
      app.inject({
        method: 'GET',
        url: `/api/projects/${seeded.febrabanProjectId}`,
        headers: { authorization: `Bearer ${lucasToken}` },
      }),
      app.inject({
        method: 'GET',
        url: `/api/projects/${seeded.febrabanProjectId}/productions`,
        headers: { authorization: `Bearer ${lucasToken}` },
      }),
      app.inject({
        method: 'GET',
        url: `/api/projects/${seeded.febrabanProjectId}/productions/${febrabanProdId}`,
        headers: { authorization: `Bearer ${lucasToken}` },
      }),
      app.inject({
        method: 'POST',
        url: `/api/projects/${seeded.febrabanProjectId}/productions/${febrabanProdId}/prompt-edit`,
        headers: { authorization: `Bearer ${lucasToken}` },
        payload: { prompt: 'Tentar alterar roteiro alheio' },
      }),
      app.inject({
        method: 'GET',
        url: `/api/projects/${seeded.febrabanProjectId}/storage/object?key=${encodeURIComponent(febrabanPdfStorageKey)}`,
        headers: { authorization: `Bearer ${lucasToken}` },
      }),
    ];

    const responses = await Promise.all(attempts);
    for (const res of responses) {
      expect(res.statusCode).toBe(403);
    }
  });

  it('impede leitura cruzada de chave S3 mesmo quando usuário é membro do seu próprio projeto', async () => {
    const crossKeyRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.lagosInternalProjectId}/storage/object?key=${encodeURIComponent(febrabanPdfStorageKey)}`,
      headers: { authorization: `Bearer ${lucasToken}` },
    });
    expect(crossKeyRes.statusCode).toBe(403);
    expect(crossKeyRes.json().code).toBe('STORAGE_ISOLATION_VIOLATION');
  });

  it('garante isolamento nativo via PostgreSQL Row-Level Security (RLS) mesmo sem cláusula WHERE', async () => {
    const rowsInLagosContext = await withProjectContext(
      dbHandle.db,
      seeded.lagosInternalProjectId,
      (tx) => tx.select().from(productions),
    );
    expect(rowsInLagosContext.some((p) => p.id === febrabanProdId)).toBe(false);

    const rowsInFebrabanContext = await withProjectContext(
      dbHandle.db,
      seeded.febrabanProjectId,
      (tx) => tx.select().from(productions),
    );
    expect(rowsInFebrabanContext.some((p) => p.id === febrabanProdId)).toBe(true);
    expect(generateSampleFebrabanMonthlyPdf).toBeDefined();
  });
});
