/**
 * Serviço de validação geral de regras de negócio e integridade da plataforma Lagos.
 * Avalia integridade estrutural de planilhas, consistência numérica (soma de sentimento 100%,
 * hierarquia de alertas, mídia offline), separação de bases, rastreabilidade e completude.
 */
import type { Periodicity, ValidationRuleConfig } from '@lagos/shared';
import type { extractedIndicators } from '../db/schema.js';

/**
 * Resultado individual da execução de uma regra de validação configurada no projeto.
 */
export interface ValidationCheckResult {
  ruleCode: string;
  label: string;
  status: 'PASSED' | 'WARNING' | 'FAILED';
  detail: string;
}

/**
 * Resumo de completude das entregas parciais esperadas (ex.: 7 dias na semanal, 3 meses na trimestral).
 */
export interface CompletenessSummary {
  isComplete: boolean;
  expectedCount: number;
  presentCount: number;
  presentLabels: string[];
  missingLabels: string[];
  missingDays: number[];
  missingMonthSlots: number[];
}

/**
 * Executa todas as regras de validação habilitadas no projeto sobre os indicadores consolidados,
 * considerando também erros/avisos de planilhas e o resumo de completude do período.
 */
export function runProjectValidationRules(params: {
  rules: ValidationRuleConfig[];
  referencePeriod: string;
  periodicity?: Periodicity;
  indicators: Array<typeof extractedIndicators.$inferSelect>;
  completeness?: CompletenessSummary;
  spreadsheetErrors?: Array<{ message: string }>;
  spreadsheetWarnings?: Array<{ message: string }>;
}): { overallPassed: boolean; checks: ValidationCheckResult[] } {
  const checks: ValidationCheckResult[] = [];

  if (params.spreadsheetErrors && params.spreadsheetErrors.length > 0) {
    checks.push({
      ruleCode: 'SPREADSHEET_INTEGRITY',
      label: 'Validação estrutural de planilha',
      status: 'FAILED',
      detail: params.spreadsheetErrors.map((e) => e.message).join(' | '),
    });
  } else if (params.spreadsheetWarnings && params.spreadsheetWarnings.length > 0) {
    checks.push({
      ruleCode: 'SPREADSHEET_INTEGRITY',
      label: 'Validação estrutural de planilha (com avisos)',
      status: 'WARNING',
      detail: params.spreadsheetWarnings.map((w) => w.message).join(' | '),
    });
  }

  for (const rule of params.rules) {
    if (!rule.enabled) continue;

    if (rule.code === 'REQUIRED_PERIOD') {
      const periodInd = params.indicators.find((i) => i.indicatorKey === 'analyzed_period');
      const ok = Boolean(periodInd?.valueText || params.referencePeriod.trim());
      checks.push({
        ruleCode: rule.code,
        label: rule.label,
        status: ok ? 'PASSED' : rule.severity === 'BLOCKING' ? 'FAILED' : 'WARNING',
        detail: ok
          ? `Período identificado: ${periodInd?.valueText ?? params.referencePeriod}`
          : 'Período analisado não encontrado no documento.',
      });
    } else if (rule.code === 'SENTIMENT_SUM_100') {
      const pos = params.indicators.find((i) => i.indicatorKey === 'sentiment_positive')?.numericValue ?? 0;
      const neu = params.indicators.find((i) => i.indicatorKey === 'sentiment_neutral')?.numericValue ?? 0;
      const neg = params.indicators.find((i) => i.indicatorKey === 'sentiment_negative')?.numericValue ?? 0;
      const sum = Math.round((pos + neu + neg) * 10) / 10;
      const ok = sum >= 99 && sum <= 101;
      checks.push({
        ruleCode: rule.code,
        label: rule.label,
        status: ok ? 'PASSED' : rule.severity === 'BLOCKING' ? 'FAILED' : 'WARNING',
        detail: ok
          ? `Distribuição consistente (${pos}% + ${neu}% + ${neg}% = ${sum}%, faixa permitida 99%–101%)`
          : `Soma de sentimento divergente (${sum}%). Esperado entre 99% e 101%.`,
      });
    } else if (rule.code === 'ALERTS_VILAIN_LTE_FEBRABAN') {
      const vilain = params.indicators.find((i) => i.indicatorKey === 'alerts_leandro_vilain')?.numericValue;
      const febraban = params.indicators.find((i) => i.indicatorKey === 'alerts_febraban')?.numericValue;
      if (vilain != null && febraban != null) {
        const ok = vilain <= febraban;
        checks.push({
          ruleCode: rule.code,
          label: rule.label,
          status: ok ? 'PASSED' : rule.severity === 'BLOCKING' ? 'FAILED' : 'WARNING',
          detail: ok
            ? `Alertas Leandro Vilain (${vilain}) <= Alertas FEBRABAN (${febraban}).`
            : `Inconsistência: alertas de Leandro Vilain (${vilain}) superam os alertas da FEBRABAN (${febraban}).`,
        });
      }
    } else if (rule.code === 'ALERTS_FEBRABAN_LTE_TOTAL') {
      const febraban = params.indicators.find((i) => i.indicatorKey === 'alerts_febraban')?.numericValue;
      const total = params.indicators.find((i) => i.indicatorKey === 'alerts_total')?.numericValue;
      if (febraban != null && total != null) {
        const ok = febraban <= total;
        checks.push({
          ruleCode: rule.code,
          label: rule.label,
          status: ok ? 'PASSED' : rule.severity === 'BLOCKING' ? 'FAILED' : 'WARNING',
          detail: ok
            ? `Alertas FEBRABAN (${febraban}) <= Total Geral de Alertas (${total}).`
            : `Inconsistência: alertas da FEBRABAN (${febraban}) superam o total geral de alertas (${total}).`,
        });
      }
    } else if (rule.code === 'OFFLINE_MEDIA_SUM_MATCH') {
      const radio = params.indicators.find((i) => i.indicatorKey === 'offline_radio')?.numericValue;
      const tv = params.indicators.find((i) => i.indicatorKey === 'offline_tv')?.numericValue;
      const print = params.indicators.find((i) => i.indicatorKey === 'offline_print')?.numericValue;
      const total = params.indicators.find((i) => i.indicatorKey === 'offline_total')?.numericValue;
      if (radio != null && tv != null && print != null && total != null) {
        const sum = radio + tv + print;
        const ok = Math.abs(sum - total) <= 1;
        checks.push({
          ruleCode: rule.code,
          label: rule.label,
          status: ok ? 'PASSED' : rule.severity === 'BLOCKING' ? 'FAILED' : 'WARNING',
          detail: ok
            ? `Mídia offline consistente: Rádio (${radio}) + TV (${tv}) + Impresso (${print}) = ${sum} ≈ Total (${total}).`
            : `Divergência na mídia offline: Rádio + TV + Impresso (${sum}) difere do total offline (${total}).`,
        });
      }
    } else if (rule.code === 'SEPARATE_SENTIMENT_BASES') {
      const sentimentItems = params.indicators.filter((i) => i.category === 'SENTIMENT');
      const basesByKey = new Map<string, Set<string>>();
      for (const item of sentimentItems) {
        if (!item.sentimentBase) continue;
        const set = basesByKey.get(item.indicatorKey) ?? new Set<string>();
        set.add(item.sentimentBase);
        basesByKey.set(item.indicatorKey, set);
      }
      const mixedKeys = Array.from(basesByKey.entries())
        .filter(([, bases]) => bases.size > 1)
        .map(([k]) => k);

      const alertsSent = sentimentItems.filter((i) => i.sentimentBase === 'ALERTS_SENT');
      const totalMentions = sentimentItems.filter((i) => i.sentimentBase === 'TOTAL_MENTIONS');
      const sumBase = (list: typeof sentimentItems) =>
        Math.round(list.reduce((acc, i) => acc + (i.numericValue ?? 0), 0) * 10) / 10;

      const alertsSumOk = alertsSent.length === 0 || (sumBase(alertsSent) >= 99 && sumBase(alertsSent) <= 101);
      const mentionsSumOk =
        totalMentions.length === 0 || (sumBase(totalMentions) >= 99 && sumBase(totalMentions) <= 101);

      const ok = mixedKeys.length === 0 && alertsSumOk && mentionsSumOk;
      checks.push({
        ruleCode: rule.code,
        label: rule.label,
        status: ok ? 'PASSED' : rule.severity === 'BLOCKING' ? 'FAILED' : 'WARNING',
        detail: ok
          ? 'Bases de sentimento (Alertas Enviados vs. Total de Menções) estritamente separadas e íntegras.'
          : `Violação de separação de bases de sentimento${mixedKeys.length ? ` (chaves misturadas: ${mixedKeys.join(', ')})` : ''}.`,
      });
    } else if (rule.code === 'MIN_INDICATORS_COUNT') {
      const min = rule.minCount ?? 3;
      const ok = params.indicators.length >= min;
      checks.push({
        ruleCode: rule.code,
        label: rule.label,
        status: ok ? 'PASSED' : rule.severity === 'BLOCKING' ? 'FAILED' : 'WARNING',
        detail: `${params.indicators.length} indicadores extraídos (mínimo exigido: ${min}).`,
      });
    } else if (rule.code === 'SOURCE_TRACEABILITY') {
      const allTraceable =
        params.indicators.length > 0 &&
        params.indicators.every(
          (i) =>
            (i.sourcePage >= 1 || i.sourceKind === 'SPREADSHEET') &&
            i.sourceExcerpt.trim().length > 0,
        );
      checks.push({
        ruleCode: rule.code,
        label: rule.label,
        status: allTraceable ? 'PASSED' : rule.severity === 'BLOCKING' ? 'FAILED' : 'WARNING',
        detail: allTraceable
          ? 'Todos os indicadores possuem rastreabilidade (página PDF ou aba/linha da planilha).'
          : 'Existem indicadores sem referência de origem.',
      });
    } else if (rule.code === 'WEEKLY_7_DAYS_COMPLETE' && params.periodicity === 'WEEKLY' && params.completeness) {
      checks.push({
        ruleCode: rule.code,
        label: rule.label,
        status: params.completeness.isComplete ? 'PASSED' : 'WARNING',
        detail: params.completeness.isComplete
          ? 'Todos os 7 dias (Segunda a Domingo) presentes na compilação semanal.'
          : `Semana incompleta (${params.completeness.presentCount}/7 dias). Faltam: ${params.completeness.missingLabels.join(', ')}.`,
      });
    } else if (rule.code === 'QUARTERLY_3_MONTHS_COMPLETE' && params.periodicity === 'QUARTERLY' && params.completeness) {
      checks.push({
        ruleCode: rule.code,
        label: rule.label,
        status: params.completeness.isComplete ? 'PASSED' : 'WARNING',
        detail: params.completeness.isComplete
          ? 'Todos os 3 meses do trimestre consolidados.'
          : `Trimestre incompleto (${params.completeness.presentCount}/3 meses). Faltam slots: ${params.completeness.missingMonthSlots.join(', ')}.`,
      });
    }
  }

  const overallPassed = !checks.some((c) => c.status === 'FAILED');
  return { overallPassed, checks };
}
