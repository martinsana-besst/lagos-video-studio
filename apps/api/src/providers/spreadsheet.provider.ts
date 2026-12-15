/**
 * Provedor de leitura, normalização e geração de planilhas (XLSX e CSV) da plataforma Lagos.
 * Utiliza `exceljs` para ler pastas de trabalho Excel preservando fórmulas e erros de cálculo,
 * além de suportar parsing de CSV (com detecção de delimitador `,` ou `;`) e geração de templates.
 */
import ExcelJSImport from 'exceljs';
import type { SpreadsheetMapping } from '@lagos/shared';

const ExcelJS =
  (ExcelJSImport as unknown as { default?: typeof ExcelJSImport }).default ?? ExcelJSImport;

/**
 * Representação normalizada de uma célula extraída de planilha XLSX, CSV ou Google Sheets.
 */
export interface ParsedCell {
  columnHeader: string;
  valueText: string;
  numericValue: number | null;
  isEmpty: boolean;
  hasFormula: boolean;
  formulaText: string | null;
  hasFormulaError: boolean;
}

/**
 * Linha de dados extraída de uma aba de planilha, indexada pelo nome do cabeçalho da coluna.
 */
export interface ParsedSheetRow {
  rowNumber: number;
  cells: Record<string, ParsedCell>;
}

/**
 * Aba individual de uma planilha com seus cabeçalhos e linhas válidas.
 */
export interface ParsedSheet {
  name: string;
  headers: string[];
  rows: ParsedSheetRow[];
}

/**
 * Estrutura unificada de pasta de trabalho retornada pelos parsers de planilha.
 */
export interface ParsedWorkbook {
  sheets: ParsedSheet[];
}

/**
 * Converte strings numéricas no padrão brasileiro ou percentual em número finito (`null` se inválido).
 */
function parseNumeric(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const cleaned = trimmed
    .replace(/%/g, '')
    .replace(/\s+/g, '')
    .replace(/\.(?=\d{3}(?:[.,]|$))/g, '')
    .replace(',', '.');
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

/**
 * Normaliza valores heterogêneos do ExcelJS (fórmulas, richText, datas, primitivos) para `ParsedCell`.
 */
function normalizeCellValue(raw: unknown): Omit<ParsedCell, 'columnHeader'> {
  if (raw === null || raw === undefined) {
    return {
      valueText: '',
      numericValue: null,
      isEmpty: true,
      hasFormula: false,
      formulaText: null,
      hasFormulaError: false,
    };
  }

  if (typeof raw === 'object' && raw !== null) {
    const obj = raw as Record<string, unknown>;
    if ('formula' in obj || 'sharedFormula' in obj) {
      const formulaText = String(obj.formula ?? obj.sharedFormula ?? '');
      const result = obj.result;
      if (
        result === undefined ||
        result === null ||
        (typeof result === 'object' && result !== null && 'error' in result)
      ) {
        return {
          valueText: formulaText ? `=${formulaText}` : '',
          numericValue: null,
          isEmpty: false,
          hasFormula: true,
          formulaText,
          hasFormulaError: true,
        };
      }
      const text = String(result).trim();
      return {
        valueText: text,
        numericValue: typeof result === 'number' ? result : parseNumeric(text),
        isEmpty: text.length === 0,
        hasFormula: true,
        formulaText,
        hasFormulaError: false,
      };
    }

    if ('richText' in obj && Array.isArray(obj.richText)) {
      const text = obj.richText.map((r: { text?: string }) => r.text ?? '').join('').trim();
      return {
        valueText: text,
        numericValue: parseNumeric(text),
        isEmpty: text.length === 0,
        hasFormula: false,
        formulaText: null,
        hasFormulaError: false,
      };
    }

    if (raw instanceof Date) {
      const iso = raw.toISOString().slice(0, 10);
      return {
        valueText: iso,
        numericValue: null,
        isEmpty: false,
        hasFormula: false,
        formulaText: null,
        hasFormulaError: false,
      };
    }
  }

  const text = String(raw).trim();
  const isRawFormula = text.startsWith('=');
  return {
    valueText: text,
    numericValue: typeof raw === 'number' ? raw : isRawFormula ? null : parseNumeric(text),
    isEmpty: text.length === 0,
    hasFormula: isRawFormula,
    formulaText: isRawFormula ? text : null,
    hasFormulaError: isRawFormula,
  };
}

/**
 * Faz o parsing de um buffer XLSX em memória extraindo abas, cabeçalhos da linha 1 e linhas preenchidas.
 */
export async function parseXlsxBuffer(buffer: Buffer): Promise<ParsedWorkbook> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);

  const sheets: ParsedSheet[] = [];
  for (const ws of workbook.worksheets) {
    const headerRow = ws.getRow(1);
    const headers: string[] = [];
    const colIndexToHeader = new Map<number, string>();

    headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      const norm = normalizeCellValue(cell.value);
      if (norm.valueText) {
        headers.push(norm.valueText);
        colIndexToHeader.set(colNumber, norm.valueText);
      }
    });

    const rows: ParsedSheetRow[] = [];
    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber === 1) return;
      const cells: Record<string, ParsedCell> = {};
      let hasAnyContent = false;

      for (const [colIdx, header] of colIndexToHeader.entries()) {
        const cellVal = row.getCell(colIdx).value;
        const parsed = normalizeCellValue(cellVal);
        if (!parsed.isEmpty) hasAnyContent = true;
        cells[header] = { columnHeader: header, ...parsed };
      }

      if (hasAnyContent) {
        rows.push({ rowNumber, cells });
      }
    });

    sheets.push({ name: ws.name, headers, rows });
  }

  return { sheets };
}

/**
 * Divide uma linha CSV respeitando aspas duplas escapadas e o delimitador detectado.
 */
function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

/**
 * Faz o parsing de um buffer CSV UTF-8 (com remoção opcional de BOM) detectando delimitador `;` ou `,`.
 */
export function parseCsvBuffer(buffer: Buffer, defaultSheetName = 'Indicadores'): ParsedWorkbook {
  const content = buffer.toString('utf8').replace(/^\uFEFF/, '');
  const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return { sheets: [{ name: defaultSheetName, headers: [], rows: [] }] };
  }

  const firstLine = lines[0];
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const headers = splitCsvLine(firstLine, delimiter).filter(Boolean);

  const rows: ParsedSheetRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], delimiter);
    const cells: Record<string, ParsedCell> = {};
    let hasAny = false;
    for (let c = 0; c < headers.length; c++) {
      const header = headers[c];
      const raw = cols[c] ?? '';
      const norm = normalizeCellValue(raw);
      if (!norm.isEmpty) hasAny = true;
      cells[header] = { columnHeader: header, ...norm };
    }
    if (hasAny) {
      rows.push({ rowNumber: i + 1, cells });
    }
  }

  return { sheets: [{ name: defaultSheetName, headers, rows }] };
}

/**
 * Gera uma planilha modelo (XLSX ou CSV) preenchida com o mapeamento de colunas e dados de exemplo.
 */
export async function generateSpreadsheetTemplate(params: {
  mapping: SpreadsheetMapping;
  format: 'xlsx' | 'csv';
  clientName: string;
}): Promise<Buffer> {
  const cols = params.mapping.columns;
  const headers = [
    cols.indicator,
    cols.value,
    cols.delta,
    cols.category,
    cols.period,
    cols.date,
  ];
  const sampleRows = [
    ['Volume de menções', 1240, '+12%', 'KPI', 'Setembro 2026', '2026-09-30'],
    ['Alcance estimado', '8,4 milhões', '+8%', 'KPI', 'Setembro 2026', '2026-09-30'],
    ['Sentimento Positivo', '24%', '', 'SENTIMENT', 'Setembro 2026', '2026-09-30'],
    ['Sentimento Neutro', '64%', '', 'SENTIMENT', 'Setembro 2026', '2026-09-30'],
    ['Sentimento Negativo', '12%', '', 'SENTIMENT', 'Setembro 2026', '2026-09-30'],
    ['Participação Online', '68%', '', 'CHANNEL', 'Setembro 2026', '2026-09-30'],
    ['Participação Offline', '32%', '', 'CHANNEL', 'Setembro 2026', '2026-09-30'],
  ];

  if (params.format === 'csv') {
    const csvLines = [
      headers.join(';'),
      ...sampleRows.map((r) => r.map((v) => String(v)).join(';')),
    ];
    return Buffer.from(csvLines.join('\n'), 'utf8');
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = `Lagos Video Studio (${params.clientName})`;
  const sheet = workbook.addWorksheet(params.mapping.sheetName);
  sheet.addRow(headers);
  for (const row of sampleRows) {
    sheet.addRow(row);
  }
  const arrBuf = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}

/**
 * Constrói um buffer XLSX a partir de cabeçalhos e linhas tabulares (incluindo células com fórmula).
 */
export async function buildXlsxFromRows(
  sheetName: string,
  headers: string[],
  rows: Array<Array<string | number | { formula: string; result?: string | number } | null>>,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  sheet.addRow(headers);
  for (const row of rows) {
    sheet.addRow(row);
  }
  const arrBuf = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}
