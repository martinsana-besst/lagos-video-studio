import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DatabaseHandle } from '../src/db/client.js';
import { runSeed, type SeededContext } from '../src/db/seed.js';
import { buildXlsxFromRows } from '../src/providers/spreadsheet.provider.js';

describe('Trimestre (completo e incompleto), comparação com períodos anteriores e tendências (RF-A03, RF-A04)', () => {
  let tmpDir: string;
  let dbHandle: DatabaseHandle;
  let seeded: SeededContext;
  let app: Awaited<ReturnType<typeof buildApp>>['app'];
  let analistaToken: string;

  const monthlyIds: string[] = [];

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lagos-qtr-'));
    const cfg = loadConfig({
      localS3Dir: path.join(tmpDir, 's3'),
      localDriveOutboxDir: path.join(tmpDir, 'drive'),
    });
    dbHandle = await createDatabase({ pgliteDataDir: 'memory://' });
    seeded = await runSeed(dbHandle.db, cfg.defaultDriveExportFolderId);
    const built = await buildApp(dbHandle.db, cfg);
    app = built.app;

    analistaToken = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'mariana.analista@lagos.studio', password: 'Senha@123' },
      })
    ).json().token;

    const months = [
      { period: 'Julho 2026', start: '2026-07-01', mentions: 1000, pos: 20, neu: 65, neg: 15 },
      { period: 'Agosto 2026', start: '2026-08-01', mentions: 1200, pos: 24, neu: 64, neg: 12 },
      { period: 'Setembro 2026', start: '2026-09-01', mentions: 1500, pos: 30, neu: 58, neg: 12 },
    ];

    for (const m of months) {
      const pRes = await app.inject({
        method: 'POST',
        url: `/api/projects/${seeded.febrabanProjectId}/productions`,
        headers: { authorization: `Bearer ${analistaToken}` },
        payload: {
          title: `Mensal ${m.period}`,
          periodicity: 'MONTHLY',
          referencePeriod: m.period,
          periodStart: m.start,
        },
      });
      const mId = pRes.json().production.id;
      monthlyIds.push(mId);

      const buf = await buildXlsxFromRows(
        'Indicadores',
        ['Indicador', 'Valor', 'Variacao', 'Categoria', 'Periodo', 'Data'],
        [
          ['Volume de menções', m.mentions, '+10%', 'KPI', m.period, m.start],
          ['Alcance estimado', '4,0 milhões', '+5%', 'KPI', m.period, m.start],
          ['Sentimento Positivo', `${m.pos}%`, null, 'SENTIMENT', m.period, m.start],
          ['Sentimento Neutro', `${m.neu}%`, null, 'SENTIMENT', m.period, m.start],
          ['Sentimento Negativo', `${m.neg}%`, null, 'SENTIMENT', m.period, m.start],
        ],
      );

      const boundary = '----lagosBoundaryQ';
      const payload = Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${m.period}.xlsx"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n`,
        ),
        buf,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);

      const impRes = await app.inject({
        method: 'POST',
        url: `/api/projects/${seeded.febrabanProjectId}/productions/${mId}/spreadsheets`,
        headers: {
          authorization: `Bearer ${analistaToken}`,
          'content-type': `multipart/form-data; boundary=${boundary}`,
        },
        payload,
      });
      expect(impRes.statusCode).toBe(201);
    }
  });

  afterAll(async () => {
    await app.close();
    await dbHandle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('calcula comparação com período anterior e tendência de alta entre produções mensais (RF-A03, RF-A04)', async () => {
    const sepDetail = await app.inject({
      method: 'GET',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${monthlyIds[2]}`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });
    expect(sepDetail.statusCode).toBe(200);
    const analytics = sepDetail.json().analytics;
    expect(analytics.comparisonsJson.length).toBeGreaterThan(0);
    const mentionsComp = analytics.comparisonsJson.find(
      (c: { indicatorKey: string }) => c.indicatorKey === 'mentions_volume',
    );
    expect(mentionsComp.previousValue).toBe('1200');
    expect(mentionsComp.currentValue).toBe('1500');
    expect(mentionsComp.deltaPct).toBe('+25%');

    const histTrend = analytics.trendsJson.find((t: { direction: string }) => t.direction === 'UPWARD');
    expect(histTrend).toBeDefined();
  });

  it('consolida trimestre completo (3 meses) e exige decisão/justificativa no trimestre com meses incompletos', async () => {
    // 1) Trimestre incompleto (apenas 2 meses vinculados)
    const incQRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        title: '3º Trimestre 2026 (Parcial)',
        periodicity: 'QUARTERLY',
        referencePeriod: 'Q3 2026',
        periodStart: '2026-07-01',
      },
    });
    const incQId = incQRes.json().production.id;

    const linkIncRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${incQId}/quarterly-sources`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        sources: [
          { monthSlot: 1, sourceProductionId: monthlyIds[0], monthLabel: 'Julho 2026' },
          { monthSlot: 2, sourceProductionId: monthlyIds[1], monthLabel: 'Agosto 2026' },
        ],
      },
    });
    expect(linkIncRes.statusCode).toBe(201);
    expect(linkIncRes.json().analytics.completenessJson.isComplete).toBe(false);
    expect(linkIncRes.json().analytics.completenessJson.missingMonthSlots).toEqual([3]);

    // Deve exigir decisão antes de gerar roteiro
    const blockedQ = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${incQId}/generate-script`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {},
    });
    expect(blockedQ.statusCode).toBe(422);
    expect(blockedQ.json().code).toBe('INCOMPLETE_PERIOD_DECISION_REQUIRED');

    // Com confirmação justificada, gera o roteiro do trimestre parcial
    const confirmQ = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${incQId}/generate-script`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        confirmIncomplete: true,
        justification: 'Setembro ainda em fechamento editorial',
      },
    });
    expect(confirmQ.statusCode).toBe(201);

    // 2) Trimestre completo (3 meses: Julho + Agosto + Setembro)
    const fullQRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        title: '3º Trimestre 2026 (Completo)',
        periodicity: 'QUARTERLY',
        referencePeriod: 'Q3 2026 Completo',
        periodStart: '2026-07-01',
      },
    });
    const fullQId = fullQRes.json().production.id;

    const linkFullRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${fullQId}/quarterly-sources`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        sources: [
          { monthSlot: 1, sourceProductionId: monthlyIds[0], monthLabel: 'Julho 2026' },
          { monthSlot: 2, sourceProductionId: monthlyIds[1], monthLabel: 'Agosto 2026' },
          { monthSlot: 3, sourceProductionId: monthlyIds[2], monthLabel: 'Setembro 2026' },
        ],
      },
    });
    expect(linkFullRes.statusCode).toBe(201);
    expect(linkFullRes.json().analytics.completenessJson.isComplete).toBe(true);
    expect(linkFullRes.json().analytics.consolidatedMetricsJson.totalMentions).toBe(3700);

    const scriptFullQ = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${fullQId}/generate-script`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {},
    });
    expect(scriptFullQ.statusCode).toBe(201);
    expect(
      scriptFullQ
        .json()
        .scriptVersion.scenesJson.some((s: { sceneType: string }) => s.sceneType === 'TRENDS_COMPARISON'),
    ).toBe(true);
  });
});
