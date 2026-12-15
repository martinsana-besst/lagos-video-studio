/**
 * Adapter de leitura de planilhas do Google Sheets para o backend da plataforma Lagos.
 * Suporta autenticação via Service Account (JWT RS256) na API Google Sheets v4
 * e fixtures locais pré-registradas para desenvolvimento offline e suíte de testes.
 */
import { importPKCS8, SignJWT } from 'jose';
import type { ParsedCell, ParsedSheetRow, ParsedWorkbook } from './spreadsheet.provider.js';

/**
 * Contrato de provedor para busca e parsing de planilhas do Google Sheets.
 */
export interface GoogleSheetsProvider {
  fetchSpreadsheet(params: {
    spreadsheetId: string;
    tabName?: string;
  }): Promise<ParsedWorkbook>;
  registerLocalFixture(spreadsheetId: string, workbook: ParsedWorkbook): void;
}

interface ServiceAccountJson {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

/**
 * Implementação REST do `GoogleSheetsProvider` com suporte a fixtures locais e API v4 oficial.
 */
export class GoogleSheetsRestAdapter implements GoogleSheetsProvider {
  private readonly localFixtures = new Map<string, ParsedWorkbook>();

  constructor(private readonly serviceAccountRawJson?: string) {
    // Fixture padrão para desenvolvimento local (FEBRABAN Google Sheets)
    this.registerLocalFixture('febraban-sheet-set-2026', {
      sheets: [
        {
          name: 'Indicadores',
          headers: ['Indicador', 'Valor', 'Variacao', 'Categoria', 'Periodo', 'Data'],
          rows: [
            {
              rowNumber: 2,
              cells: this.buildSimpleRow(
                ['Indicador', 'Valor', 'Variacao', 'Categoria', 'Periodo', 'Data'],
                ['Volume de menções', '1.480', '+19%', 'KPI', 'Setembro 2026', '2026-09-30'],
              ),
            },
            {
              rowNumber: 3,
              cells: this.buildSimpleRow(
                ['Indicador', 'Valor', 'Variacao', 'Categoria', 'Periodo', 'Data'],
                ['Alcance estimado', '9,2 milhões', '+10%', 'KPI', 'Setembro 2026', '2026-09-30'],
              ),
            },
            {
              rowNumber: 4,
              cells: this.buildSimpleRow(
                ['Indicador', 'Valor', 'Variacao', 'Categoria', 'Periodo', 'Data'],
                ['Sentimento Positivo', '28%', '', 'SENTIMENT', 'Setembro 2026', '2026-09-30'],
              ),
            },
            {
              rowNumber: 5,
              cells: this.buildSimpleRow(
                ['Indicador', 'Valor', 'Variacao', 'Categoria', 'Periodo', 'Data'],
                ['Sentimento Neutro', '60%', '', 'SENTIMENT', 'Setembro 2026', '2026-09-30'],
              ),
            },
            {
              rowNumber: 6,
              cells: this.buildSimpleRow(
                ['Indicador', 'Valor', 'Variacao', 'Categoria', 'Periodo', 'Data'],
                ['Sentimento Negativo', '12%', '', 'SENTIMENT', 'Setembro 2026', '2026-09-30'],
              ),
            },
          ],
        },
      ],
    });
  }

  /**
   * Constrói uma linha estruturada (`ParsedCell`) a partir de cabeçalhos e valores textuais de fixture.
   */
  private buildSimpleRow(headers: string[], values: string[]): Record<string, ParsedCell> {
    const out: Record<string, ParsedCell> = {};
    headers.forEach((h, idx) => {
      const txt = values[idx] ?? '';
      const cleaned = txt.replace(/%/g, '').replace(/\./g, '').replace(',', '.');
      const num = txt.trim() ? Number(cleaned) : NaN;
      out[h] = {
        columnHeader: h,
        valueText: txt,
        numericValue: Number.isFinite(num) ? num : null,
        isEmpty: txt.trim().length === 0,
        hasFormula: false,
        formulaText: null,
        hasFormulaError: false,
      };
    });
    return out;
  }

  /**
   * Registra uma planilha simulada em memória para uso local ou em testes automatizados.
   */
  registerLocalFixture(spreadsheetId: string, workbook: ParsedWorkbook): void {
    this.localFixtures.set(spreadsheetId, workbook);
  }

  /**
   * Obtém token OAuth2 somente leitura para a API do Google Sheets usando JWT RS256.
   */
  private async getAccessToken(sa: ServiceAccountJson): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const privateKey = await importPKCS8(sa.private_key, 'RS256');
    const assertion = await new SignJWT({
      scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
    })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(sa.client_email)
      .setAudience(sa.token_uri || 'https://oauth2.googleapis.com/token')
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(privateKey);

    const res = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });
    if (!res.ok) {
      throw new Error(`Google Sheets OAuth2 error: ${res.status}`);
    }
    const json = (await res.json()) as { access_token: string };
    return json.access_token;
  }

  /**
   * Busca os dados de uma planilha pelo `spreadsheetId` (priorizando fixtures locais antes da API REST).
   */
  async fetchSpreadsheet(params: {
    spreadsheetId: string;
    tabName?: string;
  }): Promise<ParsedWorkbook> {
    // Retorna fixture local imediatamente quando registrada para o ID informado
    const fixture = this.localFixtures.get(params.spreadsheetId);
    if (fixture) {
      return fixture;
    }

    if (!this.serviceAccountRawJson) {
      throw new Error(
        `GOOGLE_SHEETS_CREDENTIALS_MISSING: Credencial GOOGLE_SERVICE_ACCOUNT_JSON não configurada e planilha "${params.spreadsheetId}" não encontrada nas fixtures locais.`,
      );
    }

    const sa = JSON.parse(this.serviceAccountRawJson) as ServiceAccountJson;
    const token = await this.getAccessToken(sa);
    const rangeParam = params.tabName ? `&ranges=${encodeURIComponent(params.tabName)}` : '';
    // Solicita gridData completo para inspecionar valores formatados e eventuais fórmulas
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${params.spreadsheetId}?includeGridData=true${rangeParam}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (!res.ok) {
      throw new Error(`Google Sheets API error (${res.status})`);
    }

    const json = (await res.json()) as {
      sheets?: Array<{
        properties?: { title?: string };
        data?: Array<{
          rowData?: Array<{
            values?: Array<{
              formattedValue?: string;
              userEnteredValue?: { formulaValue?: string };
            }>;
          }>;
        }>;
      }>;
    };

    const parsedSheets = (json.sheets ?? []).map((sheet) => {
      const sheetTitle = sheet.properties?.title || 'Indicadores';
      const rowData = sheet.data?.[0]?.rowData ?? [];
      const headerCells = rowData[0]?.values ?? [];
      const headers = headerCells.map((c) => (c.formattedValue ?? '').trim()).filter(Boolean);
      const rows: ParsedSheetRow[] = [];

      for (let r = 1; r < rowData.length; r++) {
        const vals = rowData[r]?.values ?? [];
        const cells: Record<string, ParsedCell> = {};
        let hasAny = false;
        headers.forEach((h, cIdx) => {
          const cellObj = vals[cIdx];
          const text = (cellObj?.formattedValue ?? '').trim();
          const formula = cellObj?.userEnteredValue?.formulaValue ?? null;
          if (text) hasAny = true;
          const cleaned = text.replace(/%/g, '').replace(/\./g, '').replace(',', '.');
          const num = text ? Number(cleaned) : NaN;
          cells[h] = {
            columnHeader: h,
            valueText: text,
            numericValue: Number.isFinite(num) ? num : null,
            isEmpty: text.length === 0,
            hasFormula: Boolean(formula),
            formulaText: formula,
            hasFormulaError: Boolean(formula) && text.length === 0,
          };
        });
        if (hasAny) {
          rows.push({ rowNumber: r + 1, cells });
        }
      }

      return { name: sheetTitle, headers, rows };
    });

    return { sheets: parsedSheets };
  }
}
