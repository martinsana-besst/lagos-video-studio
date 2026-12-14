import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DatabaseHandle } from '../src/db/client.js';
import { runSeed, type SeededContext } from '../src/db/seed.js';
import { buildXlsxFromRows } from '../src/providers/spreadsheet.provider.js';

function createMultipartBody(filename: string, contentType: string, buf: Buffer) {
  const boundary = '----lagosSheetTestBoundary';
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
    ),
    buf,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { boundary, payload };
}

describe('Planilhas (.xlsx/.csv), Google Sheets restrito, validação estrutural, híbrido PDF+Planilha e semanal de planilhas (RF-D01b..g)', () => {
  let tmpDir: string;
  let dbHandle: DatabaseHandle;
  let seeded: SeededContext;
  let app: Awaited<ReturnType<typeof buildApp>>['app'];
  let analistaToken: string;
  let sergipeAnalistaToken: string;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lagos-sheets-'));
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

    sergipeAnalistaToken = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'sergipe.analista@lagos.studio', password: 'Senha@123' },
      })
    ).json().token;
  });

  afterAll(async () => {
    await app.close();
    await dbHandle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('TESTE OBRIGATÓRIO: planilha com coluna faltando gera erro claro, reprova validação e impede gerar roteiro/vídeo (RF-D01e)', async () => {
    const prodRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        title: 'Teste Planilha Coluna Faltando',
        periodicity: 'MONTHLY',
        referencePeriod: 'Outubro 2026',
      },
    });
    const prodId = prodRes.json().production.id;

    // Planilha .xlsx sem a coluna obrigatória "Valor"
    const brokenXlsx = await buildXlsxFromRows(
      'Indicadores',
      ['Indicador', 'Variacao', 'Categoria', 'Periodo'],
      [['Volume de menções', '+12%', 'KPI', 'Outubro 2026']],
    );
    const { boundary, payload } = createMultipartBody(
      'quebrada.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      brokenXlsx,
    );

    const uploadRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${prodId}/spreadsheets`,
      headers: {
        authorization: `Bearer ${analistaToken}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload,
    });
    expect(uploadRes.statusCode).toBe(422);
    expect(uploadRes.json().importRecord.validationStatus).toBe('INVALID_BLOCKED');
    const issue = uploadRes.json().importRecord.issuesJson[0];
    expect(issue.code).toBe('MISSING_EXPECTED_COLUMN');
    expect(issue.columnName).toBe('Valor');
    expect(issue.message).toContain('Valor');

    // Tentar gerar roteiro deve ser BLOQUEADO!
    const genBlocked = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${prodId}/generate-script`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {},
    });
    expect(genBlocked.statusCode).toBe(422);
    expect(genBlocked.json().code).toBe('SPREADSHEET_VALIDATION_FAILED');

    // Tentar renderizar vídeo também é impedido (sem roteiro aprovado)
    const renderBlocked = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${prodId}/render`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        voiceId: 'EXAVITQu4vr4xnSDxMaL',
        visualStyle: 'INSTITUCIONAL',
        autoDucking: true,
        avatarMode: 'NONE',
      },
    });
    expect([404, 422]).toContain(renderBlocked.statusCode);
  });

  it('extrai valor calculado de fórmula com aviso ao analista e bloqueia fórmula não resolvida ou célula vazia', async () => {
    const prodRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        title: 'Teste Fórmulas e Células Vazias',
        periodicity: 'MONTHLY',
        referencePeriod: 'Outubro 2026',
      },
    });
    const prodId = prodRes.json().production.id;

    // 1) CSV com fórmula não resolvida (=SOMA...) e célula vazia deve bloquear
    const badCsv = Buffer.from(
      'Indicador;Valor;Variacao;Categoria;Periodo\nVolume de menções;=SOMA(B2:B5);+5%;KPI;Outubro 2026\nAlcance estimado;;+2%;KPI;Outubro 2026\n',
      'utf8',
    );
    const csvBody = createMultipartBody('formulas_sem_calculo.csv', 'text/csv', badCsv);
    const badCsvRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${prodId}/spreadsheets`,
      headers: {
        authorization: `Bearer ${analistaToken}`,
        'content-type': `multipart/form-data; boundary=${csvBody.boundary}`,
      },
      payload: csvBody.payload,
    });
    expect(badCsvRes.statusCode).toBe(422);
    const codes = badCsvRes.json().importRecord.issuesJson.map((i: { code: string }) => i.code);
    expect(codes).toContain('UNRESOLVED_FORMULA');
    expect(codes).toContain('EMPTY_REQUIRED_CELL');

    // 2) XLSX com fórmula contendo valor calculado (result: 1950) deve emitir aviso (WARNING) e usar 1950
    const formulaXlsx = await buildXlsxFromRows(
      'Indicadores',
      ['Indicador', 'Valor', 'Variacao', 'Categoria', 'Periodo'],
      [
        ['Volume de menções', { formula: 'SUM(B10:B16)', result: 1950 }, '+15%', 'KPI', 'Outubro 2026'],
        ['Sentimento Positivo', '30%', null, 'SENTIMENT', 'Outubro 2026'],
        ['Sentimento Neutro', '58%', null, 'SENTIMENT', 'Outubro 2026'],
        ['Sentimento Negativo', '12%', null, 'SENTIMENT', 'Outubro 2026'],
      ],
    );
    const xlsxBody = createMultipartBody(
      'formula_calculada.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      formulaXlsx,
    );
    const warnRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${prodId}/spreadsheets`,
      headers: {
        authorization: `Bearer ${analistaToken}`,
        'content-type': `multipart/form-data; boundary=${xlsxBody.boundary}`,
      },
      payload: xlsxBody.payload,
    });
    expect(warnRes.statusCode).toBe(201);
    expect(warnRes.json().importRecord.validationStatus).toBe('VALID_WITH_WARNINGS');

    // Antes de confirmar ciência do aviso, geração de roteiro pede confirmação explícita
    const ackNeeded = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${prodId}/generate-script`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {},
    });
    expect(ackNeeded.statusCode).toBe(422);
    expect(ackNeeded.json().code).toBe('SPREADSHEET_WARNINGS_ACK_REQUIRED');

    // Após confirmar ciência, gera roteiro usando exatamente o valor calculado 1950
    const genOk = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${prodId}/generate-script`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: { acknowledgeSpreadsheetWarnings: true },
    });
    expect(genOk.statusCode).toBe(201);
    expect(genOk.json().scriptVersion.scenesJson[1].lockedIndicators[0].valueText).toBe('1950');
  });

  it('combina Planilha (números) + PDF (textos) no mesmo vídeo (RF-D01f) e restringe Google Sheets ao projeto (RF-D01c)', async () => {
    // 1) Sergipe tenta importar Google Sheet autorizada apenas na FEBRABAN -> 403
    const sergipeProd = (
      await app.inject({
        method: 'POST',
        url: `/api/projects/${seeded.sergipeProjectId}/productions`,
        headers: { authorization: `Bearer ${sergipeAnalistaToken}` },
        payload: {
          title: 'Sergipe Mensal',
          periodicity: 'MONTHLY',
          referencePeriod: 'Setembro 2026',
        },
      })
    ).json().production.id;

    const forbiddenSheet = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.sergipeProjectId}/productions/${sergipeProd}/import-google-sheet`,
      headers: { authorization: `Bearer ${sergipeAnalistaToken}` },
      payload: {
        spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/febraban-sheet-set-2026/edit',
      },
    });
    expect(forbiddenSheet.statusCode).toBe(403);
    expect(forbiddenSheet.json().code).toBe('SHEET_NOT_AUTHORIZED_FOR_PROJECT');

    // 2) FEBRABAN combina PDF (1.240 menções no texto) + Google Sheet autorizada (1.480 menções) -> Planilha prevalece nos números!
    const febProd = (
      await app.inject({
        method: 'POST',
        url: `/api/projects/${seeded.febrabanProjectId}/productions`,
        headers: { authorization: `Bearer ${analistaToken}` },
        payload: {
          title: 'FEBRABAN Híbrido PDF + Google Sheets',
          periodicity: 'MONTHLY',
          referencePeriod: 'Setembro 2026',
        },
      })
    ).json().production.id;

    await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${febProd}/load-sample-pdf`,
      headers: { authorization: `Bearer ${analistaToken}` },
    });

    const sheetRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${febProd}/import-google-sheet`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {
        spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/febraban-sheet-set-2026/edit',
      },
    });
    expect(sheetRes.statusCode).toBe(201);

    const scriptRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${febProd}/generate-script`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {},
    });
    expect(scriptRes.statusCode).toBe(201);
    const kpiScene = scriptRes.json().scriptVersion.scenesJson[1];
    expect(kpiScene.lockedIndicators[0].valueText).toBe('1.480');
    expect(kpiScene.lockedIndicators[0].sourceCitationLabel).toContain('Planilha');
    // Textos/destaques do PDF continuam presentes na cena de capa e alertas
    expect(scriptRes.json().scriptVersion.scenesJson[0].sourceCitation).toContain('Pág. 01');
  });

  it('consolida 7 planilhas diárias (.csv seg–dom) em vídeo semanal compilado (RF-D01g)', async () => {
    const weeklyProdId = (
      await app.inject({
        method: 'POST',
        url: `/api/projects/${seeded.febrabanProjectId}/productions`,
        headers: { authorization: `Bearer ${analistaToken}` },
        payload: {
          title: 'Semanal por Planilhas Diárias',
          periodicity: 'WEEKLY',
          referencePeriod: '07-13 dez. 2026',
        },
      })
    ).json().production.id;

    for (let day = 1; day <= 7; day++) {
      const csv = Buffer.from(
        [
          'Indicador;Valor;Variacao;Categoria;Periodo;Data',
          `Volume de menções;${100 + day * 10};+4%;KPI;07-13 dez. 2026;2026-12-${String(6 + day).padStart(2, '0')}`,
          `Sentimento Positivo;25%;;SENTIMENT;07-13 dez. 2026;2026-12-${String(6 + day).padStart(2, '0')}`,
          `Sentimento Neutro;63%;;SENTIMENT;07-13 dez. 2026;2026-12-${String(6 + day).padStart(2, '0')}`,
          `Sentimento Negativo;12%;;SENTIMENT;07-13 dez. 2026;2026-12-${String(6 + day).padStart(2, '0')}`,
        ].join('\n'),
        'utf8',
      );
      const body = createMultipartBody(`dia_${day}.csv`, 'text/csv', csv);
      const res = await app.inject({
        method: 'POST',
        url: `/api/projects/${seeded.febrabanProjectId}/productions/${weeklyProdId}/spreadsheets?dayOfWeek=${day}`,
        headers: {
          authorization: `Bearer ${analistaToken}`,
          'content-type': `multipart/form-data; boundary=${body.boundary}`,
        },
        payload: body.payload,
      });
      expect(res.statusCode).toBe(201);
    }

    const genRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${seeded.febrabanProjectId}/productions/${weeklyProdId}/generate-script`,
      headers: { authorization: `Bearer ${analistaToken}` },
      payload: {},
    });
    expect(genRes.statusCode).toBe(201);
    // Soma de 110 + 120 + 130 + 140 + 150 + 160 + 170 = 980 menções
    expect(genRes.json().scriptVersion.scenesJson[1].lockedIndicators[0].valueText).toBe('980');
  });
});
