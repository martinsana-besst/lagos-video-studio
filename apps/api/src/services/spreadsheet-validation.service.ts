import type { SpreadsheetMapping } from '@lagos/shared';
import type { ParsedWorkbook } from '../providers/spreadsheet.provider.js';

export interface SpreadsheetValidationIssue {
  severity: 'ERROR' | 'WARNING';
  code:
    | 'MISSING_EXPECTED_SHEET'
    | 'MISSING_EXPECTED_COLUMN'
    | 'EMPTY_REQUIRED_CELL'
    | 'UNRESOLVED_FORMULA'
    | 'FORMULA_CALCULATED_USED'
    | 'EMPTY_WORKBOOK_ROWS'
    | 'MISSING_REQUIRED_INDICATOR';
  sheetName: string;
  rowNumber?: number;
  columnName?: string;
  message: string;
}

export interface ValidatedSpreadsheetRow {
  indicator: string;
  valueText: string;
  numericValue: number | null;
  deltaText: string | null;
  category: string;
  period: string;
  dateText: string | null;
  dayOfWeek: number | null;
  sheetName: string;
  rowNumber: number;
  wasFormulaCalculated: boolean;
}

export interface SpreadsheetValidationResult {
  validationStatus: 'VALID' | 'VALID_WITH_WARNINGS' | 'INVALID_BLOCKED';
  issues: SpreadsheetValidationIssue[];
  extractedRows: ValidatedSpreadsheetRow[];
}

export function inferDayOfWeekFromDate(dateText: string | null): number | null {
  if (!dateText) return null;
  const iso = dateText.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!iso) return null;
  const d = new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])));
  if (Number.isNaN(d.getTime())) return null;
  const jsDay = d.getUTCDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
  return jsDay === 0 ? 7 : jsDay;
}

export function mapIndicatorLabelToKey(label: string): string {
  const norm = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (norm.includes('mencoes') || norm.includes('volume')) return 'mentions_volume';
  if (norm.includes('alcance')) return 'estimated_reach';
  if (norm.includes('periodo')) return 'analyzed_period';
  if (norm.includes('positivo')) return 'sentiment_positive';
  if (norm.includes('neutro')) return 'sentiment_neutral';
  if (norm.includes('negativo')) return 'sentiment_negative';
  if (norm.includes('online')) return 'channel_online';
  if (norm.includes('offline')) return 'channel_offline';

  return norm.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'custom_indicator';
}

export function validateParsedWorkbook(params: {
  workbook: ParsedWorkbook;
  mapping: SpreadsheetMapping;
  requireDateColumn?: boolean;
  explicitDayOfWeek?: number | null;
}): SpreadsheetValidationResult {
  const { workbook, mapping } = params;
  const issues: SpreadsheetValidationIssue[] = [];
  const extractedRows: ValidatedSpreadsheetRow[] = [];

  const targetSheet = workbook.sheets.find(
    (s) => s.name.toLowerCase() === mapping.sheetName.toLowerCase(),
  );

  if (!targetSheet) {
    issues.push({
      severity: 'ERROR',
      code: 'MISSING_EXPECTED_SHEET',
      sheetName: mapping.sheetName,
      message: `Aba esperada "${mapping.sheetName}" não encontrada na planilha. Abas encontradas: ${workbook.sheets.map((s) => s.name).join(', ') || 'nenhuma'}.`,
    });
    return { validationStatus: 'INVALID_BLOCKED', issues, extractedRows };
  }

  const requiredCols = [
    mapping.columns.indicator,
    mapping.columns.value,
    mapping.columns.period,
  ];
  if (params.requireDateColumn) {
    requiredCols.push(mapping.columns.date);
  }

  const headerLookup = new Map<string, string>();
  for (const h of targetSheet.headers) {
    headerLookup.set(h.trim().toLowerCase(), h);
  }

  const missingCols: string[] = [];
  for (const expectedCol of requiredCols) {
    if (!headerLookup.has(expectedCol.trim().toLowerCase())) {
      missingCols.push(expectedCol);
      issues.push({
        severity: 'ERROR',
        code: 'MISSING_EXPECTED_COLUMN',
        sheetName: targetSheet.name,
        columnName: expectedCol,
        message: `Coluna obrigatória "${expectedCol}" faltando na aba "${targetSheet.name}".`,
      });
    }
  }

  if (missingCols.length > 0) {
    return { validationStatus: 'INVALID_BLOCKED', issues, extractedRows };
  }

  if (targetSheet.rows.length === 0) {
    issues.push({
      severity: 'ERROR',
      code: 'EMPTY_WORKBOOK_ROWS',
      sheetName: targetSheet.name,
      message: `A aba "${targetSheet.name}" não possui linhas de dados preenchidas.`,
    });
    return { validationStatus: 'INVALID_BLOCKED', issues, extractedRows };
  }

  const colIndicator = headerLookup.get(mapping.columns.indicator.trim().toLowerCase())!;
  const colValue = headerLookup.get(mapping.columns.value.trim().toLowerCase())!;
  const colPeriod = headerLookup.get(mapping.columns.period.trim().toLowerCase())!;
  const colDelta = headerLookup.get(mapping.columns.delta.trim().toLowerCase());
  const colCategory = headerLookup.get(mapping.columns.category.trim().toLowerCase());
  const colDate = headerLookup.get(mapping.columns.date.trim().toLowerCase());

  for (const row of targetSheet.rows) {
    const cInd = row.cells[colIndicator];
    const cVal = row.cells[colValue];
    const cPer = row.cells[colPeriod];
    const cDelta = colDelta ? row.cells[colDelta] : undefined;
    const cCat = colCategory ? row.cells[colCategory] : undefined;
    const cDate = colDate ? row.cells[colDate] : undefined;

    if (!cInd || cInd.isEmpty) {
      issues.push({
        severity: 'ERROR',
        code: 'EMPTY_REQUIRED_CELL',
        sheetName: targetSheet.name,
        rowNumber: row.rowNumber,
        columnName: colIndicator,
        message: `Célula vazia na coluna obrigatória "${colIndicator}" (linha ${row.rowNumber}).`,
      });
      continue;
    }

    if (!cVal || cVal.isEmpty) {
      issues.push({
        severity: 'ERROR',
        code: 'EMPTY_REQUIRED_CELL',
        sheetName: targetSheet.name,
        rowNumber: row.rowNumber,
        columnName: colValue,
        message: `Célula vazia na coluna obrigatória "${colValue}" para "${cInd.valueText}" (linha ${row.rowNumber}).`,
      });
      continue;
    }

    if (!cPer || cPer.isEmpty) {
      issues.push({
        severity: 'ERROR',
        code: 'EMPTY_REQUIRED_CELL',
        sheetName: targetSheet.name,
        rowNumber: row.rowNumber,
        columnName: colPeriod,
        message: `Célula vazia na coluna obrigatória "${colPeriod}" (linha ${row.rowNumber}).`,
      });
      continue;
    }

    if (cVal.hasFormulaError) {
      issues.push({
        severity: 'ERROR',
        code: 'UNRESOLVED_FORMULA',
        sheetName: targetSheet.name,
        rowNumber: row.rowNumber,
        columnName: colValue,
        message: `Fórmula sem valor calculado ou com erro na coluna "${colValue}" (linha ${row.rowNumber}): "${cVal.valueText}".`,
      });
      continue;
    }

    if (cVal.hasFormula) {
      if (mapping.formulaPolicy === 'REJECT_FORMULAS') {
        issues.push({
          severity: 'ERROR',
          code: 'UNRESOLVED_FORMULA',
          sheetName: targetSheet.name,
          rowNumber: row.rowNumber,
          columnName: colValue,
          message: `Política do projeto rejeita fórmulas na coluna "${colValue}" (linha ${row.rowNumber}).`,
        });
        continue;
      }

      issues.push({
        severity: 'WARNING',
        code: 'FORMULA_CALCULATED_USED',
        sheetName: targetSheet.name,
        rowNumber: row.rowNumber,
        columnName: colValue,
        message: `Valor calculado "${cVal.valueText}" extraído de fórmula (= ${cVal.formulaText}) para "${cInd.valueText}" na linha ${row.rowNumber}. Confira antes de gerar.`,
      });
    }

    const dateText = cDate && !cDate.isEmpty ? cDate.valueText : null;
    const inferredDay = params.explicitDayOfWeek ?? inferDayOfWeekFromDate(dateText);

    extractedRows.push({
      indicator: cInd.valueText,
      valueText: cVal.valueText,
      numericValue: cVal.numericValue,
      deltaText: cDelta && !cDelta.isEmpty ? cDelta.valueText : null,
      category: cCat && !cCat.isEmpty ? cCat.valueText.toUpperCase() : 'KPI',
      period: cPer.valueText,
      dateText,
      dayOfWeek: inferredDay,
      sheetName: targetSheet.name,
      rowNumber: row.rowNumber,
      wasFormulaCalculated: cVal.hasFormula,
    });
  }

  for (const reqInd of mapping.requiredIndicators) {
    const found = extractedRows.some(
      (r) => r.indicator.trim().toLowerCase() === reqInd.trim().toLowerCase(),
    );
    if (!found) {
      issues.push({
        severity: 'ERROR',
        code: 'MISSING_REQUIRED_INDICATOR',
        sheetName: targetSheet.name,
        message: `Indicador obrigatório "${reqInd}" não encontrado nas linhas válidas da aba "${targetSheet.name}".`,
      });
    }
  }

  const hasError = issues.some((i) => i.severity === 'ERROR');
  const hasWarning = issues.some((i) => i.severity === 'WARNING');

  return {
    validationStatus: hasError
      ? 'INVALID_BLOCKED'
      : hasWarning
        ? 'VALID_WITH_WARNINGS'
        : 'VALID',
    issues,
    extractedRows,
  };
}
