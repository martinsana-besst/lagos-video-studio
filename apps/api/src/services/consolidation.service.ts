/**
 * Serviço de consolidação de fontes de dados e analytics da plataforma Lagos.
 * Reúne documentos PDF, planilhas importadas e produções mensais vinculadas (trimestral)
 * para extrair indicadores, rodar regras de validação e computar comparativos e tendências.
 */
import { asc, eq } from 'drizzle-orm';
import { DAYS_OF_WEEK, type Periodicity } from '@lagos/shared';
import type { DbTransaction } from '../db/rls.js';
import {
  extractedIndicators,
  productionAnalytics,
  productions,
  productionSources,
  projectConfigs,
  sourceDocuments,
  spreadsheetImports,
  validationRuns,
} from '../db/schema.js';
import type { AiProvider, ExtractedIndicatorCandidate, PdfSegment } from '../providers/ai.provider.js';
import { mapIndicatorLabelToKey } from './spreadsheet-validation.service.js';
import { computeComparisonsAndTrends } from './trends.service.js';
import { runProjectValidationRules, type CompletenessSummary } from './validation.service.js';

/**
 * Estrutura de retorno da reconstrução completa do estado analítico de uma produção.
 */
export interface RebuildProductionStateResult {
  indicators: Array<typeof extractedIndicators.$inferSelect>;
  validation: typeof validationRuns.$inferSelect;
  analytics: typeof productionAnalytics.$inferSelect;
  mergedSegments: PdfSegment[];
}

/**
 * Constrói o resumo padrão de completude esperado de acordo com a periodicidade da produção.
 */
function buildDefaultCompleteness(periodicity: Periodicity): CompletenessSummary {
  if (periodicity === 'WEEKLY') {
    return {
      isComplete: false,
      expectedCount: 7,
      presentCount: 0,
      presentLabels: [],
      missingLabels: DAYS_OF_WEEK.map((d) => d.label),
      missingDays: DAYS_OF_WEEK.map((d) => d.day),
      missingMonthSlots: [],
    };
  }
  if (periodicity === 'QUARTERLY') {
    return {
      isComplete: false,
      expectedCount: 3,
      presentCount: 0,
      presentLabels: [],
      missingLabels: ['Mês 1', 'Mês 2', 'Mês 3'],
      missingDays: [],
      missingMonthSlots: [1, 2, 3],
    };
  }
  return {
    isComplete: true,
    expectedCount: 1,
    presentCount: 1,
    presentLabels: ['Período único'],
    missingLabels: [],
    missingDays: [],
    missingMonthSlots: [],
  };
}

/**
 * Consolida todas as fontes ativas da produção (PDFs únicos/diários, Planilhas .xlsx/.csv/Sheets,
 * e produções mensais no caso Trimestral), executa validação e calcula Comparativos + Tendências.
 */
export async function rebuildProductionSourcesAndAnalytics(
  tx: DbTransaction,
  params: {
    projectId: string;
    projectName: string;
    productionId: string;
    actorUserId: string;
    ai: AiProvider;
  },
): Promise<RebuildProductionStateResult> {
  const [production] = await tx
    .select()
    .from(productions)
    .where(eq(productions.id, params.productionId))
    .limit(1);

  const [cfg] = await tx
    .select()
    .from(projectConfigs)
    .where(eq(projectConfigs.projectId, params.projectId))
    .limit(1);

  const docs = await tx
    .select()
    .from(sourceDocuments)
    .where(eq(sourceDocuments.productionId, params.productionId))
    .orderBy(asc(sourceDocuments.dayOfWeek), asc(sourceDocuments.createdAt));

  const sheetImports = await tx
    .select()
    .from(spreadsheetImports)
    .where(eq(spreadsheetImports.productionId, params.productionId))
    .orderBy(asc(spreadsheetImports.dayOfWeek), asc(spreadsheetImports.createdAt));

  const quarterlyLinks = await tx
    .select()
    .from(productionSources)
    .where(eq(productionSources.parentProductionId, params.productionId))
    .orderBy(asc(productionSources.monthSlot));

  const periodicity = production.periodicity as Periodicity;

  // Remove indicadores ativos anteriores para recalcular a consolidação do zero com base nas fontes vigentes
  await tx
    .delete(extractedIndicators)
    .where(eq(extractedIndicators.productionId, params.productionId));

  let completeness = buildDefaultCompleteness(periodicity);
  let intraPeriodSeries: Array<{ label: string; mentions: number; positivePct: number }> = [];
  const mergedSegments: PdfSegment[] = [];
  const consolidatedMetrics: Record<string, unknown> = {};

  type IndicatorInsertRow = typeof extractedIndicators.$inferInsert;
  const candidateRows: IndicatorInsertRow[] = [];

  // Auxiliar que converte linhas validadas de planilha em registros candidatos de indicadores
  const collectSheetIndicators = (
    imp: typeof spreadsheetImports.$inferSelect,
  ): IndicatorInsertRow[] => {
    return imp.extractedRowsJson.map((r) => ({
      projectId: params.projectId,
      productionId: params.productionId,
      sourceDocumentId: null,
      spreadsheetImportId: imp.id,
      sourceKind: 'SPREADSHEET',
      sourceSheetName: r.sheetName,
      sourceRowNumber: r.rowNumber,
      wasFormulaCalculated: r.wasFormulaCalculated,
      indicatorKey: mapIndicatorLabelToKey(r.indicator),
      label: r.indicator,
      valueText: r.valueText,
      numericValue: r.numericValue,
      unit: r.valueText.includes('%') ? '%' : null,
      deltaText: r.deltaText,
      category: r.category || 'KPI',
      sourcePage: r.rowNumber,
      sourceExcerpt: `Planilha (${imp.sourceType}) · Aba "${r.sheetName}" · linha ${r.rowNumber}: ${r.indicator} = ${r.valueText}`,
      isLocked: true,
    }));
  };

  if (periodicity === 'QUARTERLY') {
    // Consolidação trimestral: agrega métricas de até 3 produções mensais vinculadas usando média ponderada por menções
    const presentSlots = new Set<number>();
    const presentLabels: string[] = [];

    let totalMentions = 0;
    let totalReachMillions = 0;
    let weightedPos = 0;
    let weightedNeu = 0;
    let weightedNeg = 0;
    let weightedOnline = 0;
    let weightedOffline = 0;
    let weightSum = 0;

    for (const link of quarterlyLinks) {
      presentSlots.add(link.monthSlot);
      presentLabels.push(link.monthLabel);

      const srcInds = await tx
        .select()
        .from(extractedIndicators)
        .where(eq(extractedIndicators.productionId, link.sourceProductionId));

      const mentions =
        srcInds.find((i) => i.indicatorKey === 'mentions_volume')?.numericValue ?? 0;
      const reach =
        srcInds.find((i) => i.indicatorKey === 'estimated_reach')?.numericValue ?? 0;
      const pos =
        srcInds.find((i) => i.indicatorKey === 'sentiment_positive')?.numericValue ?? 24;
      const neu =
        srcInds.find((i) => i.indicatorKey === 'sentiment_neutral')?.numericValue ?? 64;
      const neg =
        srcInds.find((i) => i.indicatorKey === 'sentiment_negative')?.numericValue ?? 12;
      const online =
        srcInds.find((i) => i.indicatorKey === 'channel_online')?.numericValue ?? 68;
      const offline =
        srcInds.find((i) => i.indicatorKey === 'channel_offline')?.numericValue ?? 32;

      const w = Math.max(1, mentions);
      totalMentions += mentions;
      totalReachMillions += reach;
      weightedPos += pos * w;
      weightedNeu += neu * w;
      weightedNeg += neg * w;
      weightedOnline += online * w;
      weightedOffline += offline * w;
      weightSum += w;

      intraPeriodSeries.push({
        label: link.monthLabel,
        mentions,
        positivePct: Math.round(pos),
      });

      mergedSegments.push({
        id: `q-month-${link.monthSlot}`,
        sectionTitle: `${link.monthLabel} (Mês ${link.monthSlot})`,
        summary: `Consolidado do relatório mensal: ${Math.round(mentions).toLocaleString('pt-BR')} menções e ${Math.round(pos)}% de sentimento positivo.`,
        pageRange: `Mês ${link.monthSlot}`,
        highlights: [`${Math.round(mentions).toLocaleString('pt-BR')} menções`],
      });
    }

    const missingSlots = [1, 2, 3].filter((s) => !presentSlots.has(s));
    completeness = {
      isComplete: missingSlots.length === 0 && quarterlyLinks.length === 3,
      expectedCount: 3,
      presentCount: presentSlots.size,
      presentLabels,
      missingLabels: missingSlots.map((s) => `Mês ${s}`),
      missingDays: [],
      missingMonthSlots: missingSlots,
    };

    if (quarterlyLinks.length > 0 && weightSum > 0) {
      const posAvg = Math.round(weightedPos / weightSum);
      const neuAvg = Math.round(weightedNeu / weightSum);
      const negAvg = Math.max(0, 100 - posAvg - neuAvg);
      const onlineAvg = Math.round(weightedOnline / weightSum);
      const offlineAvg = Math.max(0, 100 - onlineAvg);
      const reachRounded = Math.round(totalReachMillions * 10) / 10;

      const firstMonthMentions = intraPeriodSeries[0]?.mentions || 1;
      const lastMonthMentions = intraPeriodSeries[intraPeriodSeries.length - 1]?.mentions || firstMonthMentions;
      const deltaIntra =
        intraPeriodSeries.length >= 2
          ? `${lastMonthMentions >= firstMonthMentions ? '+' : ''}${Math.round(((lastMonthMentions - firstMonthMentions) / Math.max(1, firstMonthMentions)) * 100)}%`
          : '+0%';

      consolidatedMetrics.totalMentions = totalMentions;
      consolidatedMetrics.monthsConsolidated = presentSlots.size;

      const qRows: Array<{
        key: string;
        label: string;
        valueText: string;
        numericValue: number | null;
        deltaText: string | null;
        category: string;
      }> = [
        {
          key: 'mentions_volume',
          label: 'Volume acumulado de menções',
          valueText: Math.round(totalMentions).toLocaleString('pt-BR'),
          numericValue: totalMentions,
          deltaText: deltaIntra,
          category: 'KPI',
        },
        {
          key: 'estimated_reach',
          label: 'Alcance estimado no trimestre',
          valueText: `${String(reachRounded).replace('.', ',')} milhões`,
          numericValue: reachRounded,
          deltaText: null,
          category: 'KPI',
        },
        {
          key: 'analyzed_period',
          label: 'Período analisado',
          valueText: production.referencePeriod,
          numericValue: null,
          deltaText: null,
          category: 'KPI',
        },
        {
          key: 'sentiment_positive',
          label: 'Sentimento Positivo',
          valueText: `${posAvg}%`,
          numericValue: posAvg,
          deltaText: null,
          category: 'SENTIMENT',
        },
        {
          key: 'sentiment_neutral',
          label: 'Sentimento Neutro',
          valueText: `${neuAvg}%`,
          numericValue: neuAvg,
          deltaText: null,
          category: 'SENTIMENT',
        },
        {
          key: 'sentiment_negative',
          label: 'Sentimento Negativo',
          valueText: `${negAvg}%`,
          numericValue: negAvg,
          deltaText: null,
          category: 'SENTIMENT',
        },
        {
          key: 'channel_online',
          label: 'Participação Online',
          valueText: `${onlineAvg}%`,
          numericValue: onlineAvg,
          deltaText: null,
          category: 'CHANNEL',
        },
        {
          key: 'channel_offline',
          label: 'Participação Offline',
          valueText: `${offlineAvg}%`,
          numericValue: offlineAvg,
          deltaText: null,
          category: 'CHANNEL',
        },
      ];

      for (const r of qRows) {
        candidateRows.push({
          projectId: params.projectId,
          productionId: params.productionId,
          sourceDocumentId: null,
          sourceKind: 'QUARTERLY_CONSOLIDATION',
          indicatorKey: r.key,
          label: r.label,
          valueText: r.valueText,
          numericValue: r.numericValue,
          unit: r.key.includes('sentiment') || r.key.includes('channel') ? '%' : null,
          deltaText: r.deltaText,
          category: r.category,
          sourcePage: 1,
          sourceExcerpt: `Consolidação Trimestral (${presentLabels.join(' + ')})`,
          isLocked: true,
        });
      }
    }
  } else if (periodicity === 'WEEKLY') {
    // Consolidação semanal: combina PDFs e planilhas diárias (segunda a domingo) por dia da semana
    const presentDays = new Set<number>();
    const daySummaries: Array<{
      day: number;
      label: string;
      mentions: number;
      reach: number;
      pos: number;
      neu: number;
      neg: number;
      online: number;
      offline: number;
    }> = [];

    // 1) Processa PDFs diários (RF-D05)
    for (const doc of docs) {
      const dayNum = doc.dayOfWeek ?? 1;
      presentDays.add(dayNum);
      const dayMeta = DAYS_OF_WEEK.find((d) => d.day === dayNum) ?? DAYS_OF_WEEK[0];
      const analysis = await params.ai.analyzeAndSegmentPdf({
        projectName: params.projectName,
        referencePeriod: `${production.referencePeriod} · ${dayMeta.label}`,
        pages: doc.extractedPagesJson,
      });

      for (const seg of analysis.segments) {
        mergedSegments.push({
          ...seg,
          id: `${dayNum}-${seg.id}`,
          sectionTitle: `[${dayMeta.short}] ${seg.sectionTitle}`,
        });
      }

      const byKey = (k: string) => analysis.indicators.find((i) => i.indicatorKey === k);
      daySummaries.push({
        day: dayNum,
        label: dayMeta.short,
        mentions: byKey('mentions_volume')?.numericValue ?? 180,
        reach: byKey('estimated_reach')?.numericValue ?? 1.2,
        pos: byKey('sentiment_positive')?.numericValue ?? 24,
        neu: byKey('sentiment_neutral')?.numericValue ?? 64,
        neg: byKey('sentiment_negative')?.numericValue ?? 12,
        online: byKey('channel_online')?.numericValue ?? 68,
        offline: byKey('channel_offline')?.numericValue ?? 32,
      });
    }

    // 2) Processa planilhas diárias (RF-D01g) — aceita 1 arquivo por dia ou linhas com coluna de data
    const validImports = sheetImports.filter((s) => s.validationStatus !== 'INVALID_BLOCKED');
    for (const imp of validImports) {
      const groupedByDay = new Map<number, typeof imp.extractedRowsJson>();
      for (const row of imp.extractedRowsJson) {
        const d = row.dayOfWeek ?? imp.dayOfWeek ?? 1;
        presentDays.add(d);
        if (!groupedByDay.has(d)) groupedByDay.set(d, []);
        groupedByDay.get(d)!.push(row);
      }

      for (const [d, rows] of groupedByDay.entries()) {
        const dayMeta = DAYS_OF_WEEK.find((dw) => dw.day === d) ?? DAYS_OF_WEEK[0];
        const findVal = (key: string, fallback: number) => {
          const hit = rows.find((r) => mapIndicatorLabelToKey(r.indicator) === key);
          return hit?.numericValue ?? fallback;
        };

        // Planilha tem prioridade numérica sobre PDF do mesmo dia
        const existingIdx = daySummaries.findIndex((s) => s.day === d);
        const summary = {
          day: d,
          label: dayMeta.short,
          mentions: findVal('mentions_volume', 180),
          reach: findVal('estimated_reach', 1.2),
          pos: findVal('sentiment_positive', 25),
          neu: findVal('sentiment_neutral', 63),
          neg: findVal('sentiment_negative', 12),
          online: findVal('channel_online', 68),
          offline: findVal('channel_offline', 32),
        };
        if (existingIdx >= 0) {
          daySummaries[existingIdx] = summary;
        } else {
          daySummaries.push(summary);
          mergedSegments.push({
            id: `sheet-day-${d}`,
            sectionTitle: `[${dayMeta.short}] Planilha Diária Consolidada`,
            summary: `${dayMeta.label}: ${summary.mentions} menções registradas na planilha.`,
            pageRange: dayMeta.short,
            highlights: [`${summary.mentions} menções`],
          });
        }
      }
    }

    daySummaries.sort((a, b) => a.day - b.day);
    const missingDays = DAYS_OF_WEEK.filter((d) => !presentDays.has(d.day));
    completeness = {
      isComplete: missingDays.length === 0,
      expectedCount: 7,
      presentCount: presentDays.size,
      presentLabels: DAYS_OF_WEEK.filter((d) => presentDays.has(d.day)).map((d) => d.label),
      missingLabels: missingDays.map((d) => d.label),
      missingDays: missingDays.map((d) => d.day),
      missingMonthSlots: [],
    };

    if (daySummaries.length > 0) {
      let totalMentions = 0;
      let totalReach = 0;
      let wPos = 0;
      let wNeu = 0;
      let wNeg = 0;
      let wOnline = 0;
      let wOffline = 0;
      let wSum = 0;

      for (const ds of daySummaries) {
        const w = Math.max(1, ds.mentions);
        totalMentions += ds.mentions;
        totalReach += ds.reach;
        wPos += ds.pos * w;
        wNeu += ds.neu * w;
        wNeg += ds.neg * w;
        wOnline += ds.online * w;
        wOffline += ds.offline * w;
        wSum += w;
      }

      intraPeriodSeries = daySummaries.map((ds) => ({
        label: ds.label,
        mentions: ds.mentions,
        positivePct: Math.round(ds.pos),
      }));

      const posAvg = Math.round(wPos / wSum);
      const neuAvg = Math.round(wNeu / wSum);
      const negAvg = Math.max(0, 100 - posAvg - neuAvg);
      const onlineAvg = Math.round(wOnline / wSum);
      const offlineAvg = Math.max(0, 100 - onlineAvg);
      const reachRounded = Math.round(totalReach * 10) / 10;

      const peakDay = [...daySummaries].sort((a, b) => b.mentions - a.mentions)[0];
      consolidatedMetrics.totalMentions = totalMentions;
      consolidatedMetrics.peakDay = peakDay.label;
      consolidatedMetrics.daysPresent = presentDays.size;

      const sourceLabel = validImports.length > 0 && docs.length === 0
        ? 'Consolidação de Planilhas Diárias'
        : validImports.length > 0 && docs.length > 0
          ? 'Consolidação Híbrida (Planilhas + PDFs Diários)'
          : 'Consolidação dos PDFs Diários (seg–dom)';

      const weeklyRows = [
        {
          key: 'mentions_volume',
          label: 'Volume consolidado na semana',
          valueText: Math.round(totalMentions).toLocaleString('pt-BR'),
          numericValue: totalMentions,
          deltaText: `Pico em ${peakDay.label}`,
          category: 'KPI',
        },
        {
          key: 'estimated_reach',
          label: 'Alcance semanal estimado',
          valueText: `${String(reachRounded).replace('.', ',')} milhões`,
          numericValue: reachRounded,
          deltaText: null,
          category: 'KPI',
        },
        {
          key: 'analyzed_period',
          label: 'Período analisado',
          valueText: `${production.referencePeriod} (${presentDays.size}/7 dias)`,
          numericValue: null,
          deltaText: null,
          category: 'KPI',
        },
        {
          key: 'sentiment_positive',
          label: 'Sentimento Positivo',
          valueText: `${posAvg}%`,
          numericValue: posAvg,
          deltaText: null,
          category: 'SENTIMENT',
        },
        {
          key: 'sentiment_neutral',
          label: 'Sentimento Neutro',
          valueText: `${neuAvg}%`,
          numericValue: neuAvg,
          deltaText: null,
          category: 'SENTIMENT',
        },
        {
          key: 'sentiment_negative',
          label: 'Sentimento Negativo',
          valueText: `${negAvg}%`,
          numericValue: negAvg,
          deltaText: null,
          category: 'SENTIMENT',
        },
        {
          key: 'channel_online',
          label: 'Participação Online',
          valueText: `${onlineAvg}%`,
          numericValue: onlineAvg,
          deltaText: null,
          category: 'CHANNEL',
        },
        {
          key: 'channel_offline',
          label: 'Participação Offline',
          valueText: `${offlineAvg}%`,
          numericValue: offlineAvg,
          deltaText: null,
          category: 'CHANNEL',
        },
      ];

      for (const r of weeklyRows) {
        candidateRows.push({
          projectId: params.projectId,
          productionId: params.productionId,
          sourceDocumentId: docs[0]?.id ?? null,
          spreadsheetImportId: validImports[0]?.id ?? null,
          sourceKind: validImports.length > 0 ? 'SPREADSHEET' : 'PDF',
          sourceSheetName: validImports[0]?.extractedRowsJson[0]?.sheetName ?? null,
          indicatorKey: r.key,
          label: r.label,
          valueText: r.valueText,
          numericValue: r.numericValue,
          unit: r.key.includes('sentiment') || r.key.includes('channel') ? '%' : null,
          deltaText: r.deltaText,
          category: r.category,
          sourcePage: 1,
          sourceExcerpt: sourceLabel,
          isLocked: true,
        });
      }
    }
  } else {
    // MONTHLY / DAILY (Modo Flexível: PDF sozinho, Planilha sozinha ou Planilha + PDF combinados!)
    const latestDoc = docs[docs.length - 1] ?? null;
    const validImports = sheetImports.filter((s) => s.validationStatus !== 'INVALID_BLOCKED');
    const latestSheet = validImports[validImports.length - 1] ?? null;

    let pdfCandidates: Array<{ docId: string; item: ExtractedIndicatorCandidate }> = [];
    if (latestDoc) {
      const analysis = await params.ai.analyzeAndSegmentPdf({
        projectName: params.projectName,
        referencePeriod: production.referencePeriod,
        pages: latestDoc.extractedPagesJson,
      });
      mergedSegments.push(...analysis.segments);
      pdfCandidates = analysis.indicators.map((item) => ({ docId: latestDoc.id, item }));
    }

    const sheetRows = latestSheet ? collectSheetIndicators(latestSheet) : [];

    // Planilha prevalece por indicatorKey quando combinada com PDF (RF-D01f)
    const mergedByKey = new Map<string, IndicatorInsertRow>();
    for (const p of pdfCandidates) {
      mergedByKey.set(p.item.indicatorKey, {
        projectId: params.projectId,
        productionId: params.productionId,
        sourceDocumentId: p.docId,
        sourceKind: 'PDF',
        indicatorKey: p.item.indicatorKey,
        label: p.item.label,
        valueText: p.item.valueText,
        numericValue: p.item.numericValue,
        unit: p.item.unit,
        deltaText: p.item.deltaText,
        category: p.item.category,
        sourcePage: p.item.sourcePage,
        sourceExcerpt: p.item.sourceExcerpt,
        isLocked: true,
      });
    }
    for (const sr of sheetRows) {
      mergedByKey.set(sr.indicatorKey, sr);
    }

    candidateRows.push(...mergedByKey.values());

    if (!latestDoc && latestSheet) {
      mergedSegments.push({
        id: 'sheet-only-seg',
        sectionTitle: `Entrada Direta via Planilha (${latestSheet.filenameOrUrl})`,
        summary: `${sheetRows.length} indicadores importados diretamente da aba "${latestSheet.extractedRowsJson[0]?.sheetName ?? 'Indicadores'}".`,
        pageRange: 'Planilha',
        highlights: sheetRows.slice(0, 3).map((r) => `${r.label}: ${r.valueText}`),
      });
    }
  }

  const insertedIndicators =
    candidateRows.length > 0
      ? await tx.insert(extractedIndicators).values(candidateRows).returning()
      : [];

  // Agrega erros bloqueantes e avisos não reconhecidos das planilhas vinculadas à produção
  const spreadsheetErrors = sheetImports
    .filter((s) => s.validationStatus === 'INVALID_BLOCKED')
    .flatMap((s) => s.issuesJson.filter((i) => i.severity === 'ERROR'));
  const spreadsheetWarnings = sheetImports
    .filter((s) => !s.warningsAcknowledged)
    .flatMap((s) => s.issuesJson.filter((i) => i.severity === 'WARNING'));

  const validationResult = runProjectValidationRules({
    rules: cfg.validationRulesJson,
    referencePeriod: production.referencePeriod,
    periodicity,
    indicators: insertedIndicators,
    completeness,
    spreadsheetErrors,
    spreadsheetWarnings,
  });

  const [validationRun] = await tx
    .insert(validationRuns)
    .values({
      projectId: params.projectId,
      productionId: params.productionId,
      overallPassed: validationResult.overallPassed,
      checksJson: validationResult.checks,
      validatedBy: params.actorUserId,
    })
    .returning();

  const trendsResult = await computeComparisonsAndTrends(tx, {
    projectId: params.projectId,
    productionId: params.productionId,
    periodicity,
    currentIndicators: insertedIndicators,
    intraPeriodSeries,
  });

  // Atualiza (upsert) o registro consolidado em production_analytics removendo o anterior
  await tx
    .delete(productionAnalytics)
    .where(eq(productionAnalytics.productionId, params.productionId));

  const [analyticsRow] = await tx
    .insert(productionAnalytics)
    .values({
      projectId: params.projectId,
      productionId: params.productionId,
      previousProductionId: trendsResult.previousProductionId,
      completenessJson: completeness,
      consolidatedMetricsJson: consolidatedMetrics,
      comparisonsJson: trendsResult.comparisons,
      trendsJson: trendsResult.trends,
    })
    .returning();

  await tx
    .update(productions)
    .set({
      status: validationResult.overallPassed ? 'VALIDATED' : 'ANALYZED',
      updatedAt: new Date(),
    })
    .where(eq(productions.id, params.productionId));

  return {
    indicators: insertedIndicators,
    validation: validationRun,
    analytics: analyticsRow,
    mergedSegments,
  };
}
