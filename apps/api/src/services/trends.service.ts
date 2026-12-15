/**
 * Serviço de análise comparativa e cálculo de tendências da plataforma Lagos.
 * Compara a produção atual com produções anteriores da mesma periodicidade,
 * classifica a direção das séries históricas e gera séries intra-período (semanal/trimestral).
 */
import { and, asc, eq, ne } from 'drizzle-orm';
import type { DbTransaction } from '../db/rls.js';
import { extractedIndicators, productions } from '../db/schema.js';

/**
 * Métrica comparativa entre o período atual e o período imediatamente anterior.
 */
export interface ComparisonMetric {
  indicatorKey: string;
  label: string;
  currentValue: string;
  previousValue: string;
  deltaPct: string;
  numericDeltaPct: number;
}

/**
 * Tendência calculada sobre uma série temporal com direção classificada e texto explicativo.
 */
export interface TrendMetric {
  metric: string;
  direction: 'UPWARD' | 'DOWNWARD' | 'STABLE' | 'VOLATILE';
  insight: string;
  points: Array<{ label: string; value: number }>;
}

/**
 * Classifica a direção predominante de uma série numérica em UPWARD, DOWNWARD, STABLE ou VOLATILE.
 */
function classifyDirection(values: number[]): 'UPWARD' | 'DOWNWARD' | 'STABLE' | 'VOLATILE' {
  if (values.length < 2) return 'STABLE';
  const first = values[0];
  const last = values[values.length - 1];
  const base = Math.abs(first) < 1e-6 ? 1 : Math.abs(first);
  const pct = ((last - first) / base) * 100;

  let ups = 0;
  let downs = 0;
  for (let i = 1; i < values.length; i++) {
    if (values[i] > values[i - 1]) ups++;
    else if (values[i] < values[i - 1]) downs++;
  }

  if (Math.abs(pct) <= 3) {
    return ups > 0 && downs > 0 ? 'VOLATILE' : 'STABLE';
  }
  if (ups > 0 && downs > 0 && values.length >= 3 && Math.abs(pct) < 8) {
    return 'VOLATILE';
  }
  return pct > 0 ? 'UPWARD' : 'DOWNWARD';
}

/**
 * Formata valores numéricos arredondados seguindo o padrão brasileiro (pt-BR).
 */
function formatPtBrNumber(num: number): string {
  return Math.round(num).toLocaleString('pt-BR');
}

/**
 * Calcula comparativos período-a-período e tendências históricas e intra-período
 * para a produção informada, retornando também o ID da produção anterior de referência.
 */
export async function computeComparisonsAndTrends(
  tx: DbTransaction,
  params: {
    projectId: string;
    productionId: string;
    periodicity: string;
    currentIndicators: Array<typeof extractedIndicators.$inferSelect>;
    intraPeriodSeries?: Array<{ label: string; mentions: number; positivePct: number }>;
  },
): Promise<{
  previousProductionId: string | null;
  comparisons: ComparisonMetric[];
  trends: TrendMetric[];
}> {
  const peerProductions = await tx
    .select()
    .from(productions)
    .where(
      and(
        eq(productions.projectId, params.projectId),
        eq(productions.periodicity, params.periodicity),
        ne(productions.id, params.productionId),
      ),
    )
    .orderBy(asc(productions.periodStart), asc(productions.createdAt));

  // Filtra apenas produções pares que já possuam indicadores extraídos
  const peersWithIndicators: Array<{
    production: typeof productions.$inferSelect;
    indicators: Array<typeof extractedIndicators.$inferSelect>;
  }> = [];

  for (const peer of peerProductions) {
    const inds = await tx
      .select()
      .from(extractedIndicators)
      .where(eq(extractedIndicators.productionId, peer.id));
    if (inds.length > 0) {
      peersWithIndicators.push({ production: peer, indicators: inds });
    }
  }

  const previousPeer =
    peersWithIndicators.length > 0 ? peersWithIndicators[peersWithIndicators.length - 1] : null;

  const comparisons: ComparisonMetric[] = [];
  const trends: TrendMetric[] = [];

  if (previousPeer) {
    const compareKeys = [
      { key: 'mentions_volume', label: 'Volume de menções', isPercent: false },
      { key: 'sentiment_positive', label: 'Sentimento Positivo', isPercent: true },
      { key: 'sentiment_negative', label: 'Sentimento Negativo', isPercent: true },
    ];

    for (const spec of compareKeys) {
      const cur = params.currentIndicators.find((i) => i.indicatorKey === spec.key);
      const prev = previousPeer.indicators.find((i) => i.indicatorKey === spec.key);
      if (cur?.numericValue != null && prev?.numericValue != null && prev.numericValue !== 0) {
        const diffPct = ((cur.numericValue - prev.numericValue) / Math.abs(prev.numericValue)) * 100;
        const rounded = Math.round(diffPct * 10) / 10;
        const sign = rounded > 0 ? '+' : '';
        comparisons.push({
          indicatorKey: spec.key,
          label: spec.label,
          currentValue: cur.valueText,
          previousValue: prev.valueText,
          deltaPct: `${sign}${rounded}%`,
          numericDeltaPct: rounded,
        });
      }
    }

    // Série histórica multi-período para volume de menções
    const historicalPoints = peersWithIndicators
      .map((p) => ({
        label: p.production.referencePeriod,
        value: p.indicators.find((i) => i.indicatorKey === 'mentions_volume')?.numericValue ?? null,
      }))
      .filter((pt): pt is { label: string; value: number } => pt.value !== null);

    const curMentions =
      params.currentIndicators.find((i) => i.indicatorKey === 'mentions_volume')?.numericValue ?? null;
    if (curMentions !== null) {
      historicalPoints.push({ label: 'Atual', value: curMentions });
    }

    if (historicalPoints.length >= 2) {
      const dir = classifyDirection(historicalPoints.map((p) => p.value));
      const first = historicalPoints[0].value;
      const last = historicalPoints[historicalPoints.length - 1].value;
      const pct = Math.round(((last - first) / Math.max(1, Math.abs(first))) * 100);
      trends.push({
        metric: 'Volume de menções (Série Histórica)',
        direction: dir,
        insight: `Evolução de ${formatPtBrNumber(first)} para ${formatPtBrNumber(last)} menções (${pct >= 0 ? '+' : ''}${pct}% frente ao histórico).`,
        points: historicalPoints,
      });
    }
  }

  // Série intra-período (Seg->Dom para semanal ou Mês 1->3 para trimestral)
  if (params.intraPeriodSeries && params.intraPeriodSeries.length >= 2) {
    const vals = params.intraPeriodSeries.map((s) => s.mentions);
    const dir = classifyDirection(vals);
    const peak = [...params.intraPeriodSeries].sort((a, b) => b.mentions - a.mentions)[0];
    trends.push({
      metric: 'Evolução dentro do período',
      direction: dir,
      insight: `Pico de cobertura registrado em ${peak.label} com ${formatPtBrNumber(peak.mentions)} menções.`,
      points: params.intraPeriodSeries.map((s) => ({ label: s.label, value: s.mentions })),
    });

    const sentVals = params.intraPeriodSeries.map((s) => s.positivePct);
    const sentDir = classifyDirection(sentVals);
    trends.push({
      metric: 'Sentimento Positivo',
      direction: sentDir,
      insight: `Sentimento positivo variou de ${sentVals[0]}% para ${sentVals[sentVals.length - 1]}% ao longo do período.`,
      points: params.intraPeriodSeries.map((s) => ({ label: s.label, value: s.positivePct })),
    });
  }

  return {
    previousProductionId: previousPeer?.production.id ?? null,
    comparisons,
    trends,
  };
}
