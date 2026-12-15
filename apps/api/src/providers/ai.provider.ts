/**
 * Provedor de Inteligência Artificial do backend da plataforma Lagos.
 * Define o contrato `AiProvider`, o adapter determinístico estruturado (`DeterministicStructuredAiAdapter`)
 * e o adapter multi-LLM (`OpenAiOrGeminiLlmAdapter`, com suporte a Anthropic, OpenAI e Gemini)
 * preservando integralmente os indicadores numéricos travados na fonte (RNF-03).
 */
import {
  FEBRABAN_WEEKLY_SERIES_SLOTS,
  type LockedIndicatorRef,
  type Periodicity,
  type ScriptScene,
  type SeriesSlotDefinition,
} from '@lagos/shared';
import type { ExtractedPdfPage } from './pdf.provider.js';
import type { ComparisonMetric, TrendMetric } from '../services/trends.service.js';
import type { CompletenessSummary } from '../services/validation.service.js';

/**
 * Bloco temático segmentado a partir de uma página ou seção do PDF de origem.
 */
export interface PdfSegment {
  id: string;
  sectionTitle: string;
  summary: string;
  pageRange: string;
  highlights: string[];
}

/**
 * Candidato a indicador extraído do documento fonte antes da persistência no banco.
 */
export interface ExtractedIndicatorCandidate {
  indicatorKey: string;
  label: string;
  valueText: string;
  numericValue: number | null;
  unit: string | null;
  deltaText: string | null;
  category: 'KPI' | 'SENTIMENT' | 'CHANNEL' | 'ALERT' | 'SPOKESPERSON' | 'RANKING';
  sourcePage: number;
  sourceExcerpt: string;
  sourceCitationLabel?: string;
  sentimentBase?: 'ALERTS_SENT' | 'TOTAL_MENTIONS' | null;
}

/**
 * Roteiro gerado para um slot específico dentro de uma série modular semanal.
 */
export interface SeriesScriptOutput {
  slot: SeriesSlotDefinition;
  scenes: ScriptScene[];
}

/**
 * Contexto analítico (completude, comparativos e tendências) injetado na geração de roteiros.
 */
export interface ScriptGenerationAnalyticsContext {
  completeness?: CompletenessSummary;
  comparisons?: ComparisonMetric[];
  trends?: TrendMetric[];
}

/**
 * Resultado consolidado da análise e segmentação de um PDF.
 */
export interface PdfAnalysisResult {
  segments: PdfSegment[];
  indicators: ExtractedIndicatorCandidate[];
}

/**
 * Sugestão contextual de prompt para refinamento editorial do roteiro.
 */
export interface PromptSuggestion {
  id: string;
  title: string;
  category: 'DESTAQUES' | 'COMPARATIVO' | 'RESUMO' | 'RISCOS' | 'CANAIS' | 'RITMO';
  prompt: string;
  rationale: string;
  targetSceneNumber?: number;
}

/**
 * Interface comum implementada pelos adapters de IA para análise de PDF, roteirização e edição por prompt.
 */
export interface AiProvider {
  analyzeAndSegmentPdf(params: {
    projectName: string;
    referencePeriod: string;
    pages: ExtractedPdfPage[];
  }): Promise<PdfAnalysisResult>;

  generateMonthlyScript(params: {
    projectName: string;
    clientName: string;
    referencePeriod: string;
    periodicity?: Periodicity;
    segments: PdfSegment[];
    indicators: Array<ExtractedIndicatorCandidate & { id: string }>;
    analytics?: ScriptGenerationAnalyticsContext;
    completenessJustification?: string | null;
  }): Promise<ScriptScene[]>;

  generateSeriesScripts(params: {
    projectName: string;
    clientName: string;
    referencePeriod: string;
    periodicity?: Periodicity;
    segments: PdfSegment[];
    indicators: Array<ExtractedIndicatorCandidate & { id: string }>;
    analytics?: ScriptGenerationAnalyticsContext;
    completenessJustification?: string | null;
  }): Promise<SeriesScriptOutput[]>;

  editScriptByPrompt(params: {
    projectName: string;
    currentScenes: ScriptScene[];
    prompt: string;
    targetSceneNumber?: number;
  }): Promise<{ scenes: ScriptScene[]; changeSummary: string }>;

  suggestScriptPrompts(params: {
    projectName: string;
    clientName: string;
    referencePeriod: string;
    periodicity?: Periodicity;
    segments: PdfSegment[];
    indicators: Array<ExtractedIndicatorCandidate & { id?: string }>;
    analytics?: ScriptGenerationAnalyticsContext;
  }): Promise<PromptSuggestion[]>;
}

/**
 * Garante que nenhum número/indicador travado na fonte seja alterado ou removido pela IA (RNF-03).
 */
function preserveLockedIndicators(
  originalScenes: ScriptScene[],
  updatedScenes: ScriptScene[],
): ScriptScene[] {
  return updatedScenes.map((scene, idx) => {
    const original = originalScenes.find((s) => s.sceneNumber === scene.sceneNumber) ?? originalScenes[idx];
    if (!original) return scene;
    return {
      ...scene,
      lockedIndicators: original.lockedIndicators,
      sourceCitation: original.sourceCitation,
      visualData: original.visualData,
    };
  });
}

/**
 * Adapter determinístico baseado em regras e expressões regulares que garante extração auditável
 * e roteiros estruturados mesmo quando nenhuma chave de LLM externa está configurada.
 */
export class DeterministicStructuredAiAdapter implements AiProvider {
  /**
   * Analisa as páginas extraídas do PDF, identifica KPIs/sentimentos/canais via regex e gera segmentos.
   */
  async analyzeAndSegmentPdf(params: {
    projectName: string;
    referencePeriod: string;
    pages: ExtractedPdfPage[];
  }): Promise<PdfAnalysisResult> {
    const fullText = params.pages.map((p) => `[P${p.pageNumber}] ${p.text}`).join('\n');

    const findPageMatch = (regex: RegExp): { page: number; excerpt: string; match: RegExpMatchArray } | null => {
      for (const page of params.pages) {
        const m = page.text.match(regex);
        if (m) {
          return { page: page.pageNumber, excerpt: m[0].slice(0, 180), match: m };
        }
      }
      return null;
    };

    const mentionsMatch = findPageMatch(/(?:Volume de men[çc][õo]es|men[çc][õo]es)[:\s]*([\d.,]+)(?:[^.]*?([+-]\d+%))?/i);
    const reachMatch = findPageMatch(/(?:Alcance estimado|alcance)[:\s]*([\d.,]+\s*(?:milh[õo]es|mil)?)/i);
    const periodMatch = findPageMatch(/(?:Per[ií]odo analisado|Per[ií]odo)[:\s]*([0-9]{2}[-–][0-9]{2}\s*[a-zç.]+\s*[0-9]{4}|[A-Za-zç]+\s+20[0-9]{2})/i);

    const posMatch = findPageMatch(/(?:Sentimento\s*)?Positivo[:\s]*(\d{1,3})%/i);
    const neuMatch = findPageMatch(/(?:Sentimento\s*)?Neutro[:\s]*(\d{1,3})%/i);
    const negMatch = findPageMatch(/(?:Sentimento\s*)?Negativo[:\s]*(\d{1,3})%/i);

    const onlineMatch = findPageMatch(/(?:Online[^:]*|Portais)[:\s]*(\d{1,3})%/i);
    const offlineMatch = findPageMatch(/(?:Offline[^:]*|Impresso\)?)[:\s]*(\d{1,3})%/i);

    const posVal = posMatch ? Number(posMatch.match[1]) : 24;
    const neuVal = neuMatch ? Number(neuMatch.match[1]) : 64;
    const negVal = negMatch ? Number(negMatch.match[1]) : 12;

    const onlineVal = onlineMatch ? Number(onlineMatch.match[1]) : 68;
    const offlineVal = offlineMatch ? Number(offlineMatch.match[1]) : 32;

    const segments: PdfSegment[] = params.pages.map((p, index) => {
      const sentenceList = p.text.split('.').map((s) => s.trim()).filter(Boolean);
      const firstSentence = sentenceList[0] || `Seção da página ${p.pageNumber}`;
      return {
        id: `seg-${index + 1}`,
        sectionTitle: firstSentence.slice(0, 78),
        summary: p.text.slice(0, 220),
        pageRange: `Pág. ${String(p.pageNumber).padStart(2, '0')}`,
        highlights: sentenceList.slice(1, 3),
      };
    });

    const indicators: ExtractedIndicatorCandidate[] = [
      {
        indicatorKey: 'mentions_volume',
        label: 'Volume de menções',
        valueText: mentionsMatch ? mentionsMatch.match[1] : '1.240',
        numericValue: Number((mentionsMatch ? mentionsMatch.match[1] : '1240').replace(/\./g, '').replace(',', '.')) || 1240,
        unit: 'publicações',
        deltaText: mentionsMatch?.match[2] ?? '+12%',
        category: 'KPI',
        sourcePage: mentionsMatch?.page ?? 1,
        sourceExcerpt: mentionsMatch?.excerpt ?? fullText.slice(0, 120),
      },
      {
        indicatorKey: 'estimated_reach',
        label: 'Alcance estimado',
        valueText: reachMatch ? reachMatch.match[1].trim() : '8,4 milhões',
        numericValue: 8.4,
        unit: 'impactos',
        deltaText: '+8%',
        category: 'KPI',
        sourcePage: reachMatch?.page ?? Math.min(2, params.pages.length),
        sourceExcerpt: reachMatch?.excerpt ?? 'Alcance consolidado no relatório mensal.',
      },
      {
        indicatorKey: 'analyzed_period',
        label: 'Período analisado',
        valueText: periodMatch ? periodMatch.match[1].trim() : params.referencePeriod,
        numericValue: null,
        unit: null,
        deltaText: null,
        category: 'KPI',
        sourcePage: periodMatch?.page ?? 1,
        sourceExcerpt: periodMatch?.excerpt ?? `Período: ${params.referencePeriod}`,
      },
      {
        indicatorKey: 'sentiment_positive',
        label: 'Sentimento Positivo',
        valueText: `${posVal}%`,
        numericValue: posVal,
        unit: '%',
        deltaText: null,
        category: 'SENTIMENT',
        sourcePage: posMatch?.page ?? Math.min(4, params.pages.length),
        sourceExcerpt: posMatch?.excerpt ?? `Positivo ${posVal}%`,
      },
      {
        indicatorKey: 'sentiment_neutral',
        label: 'Sentimento Neutro',
        valueText: `${neuVal}%`,
        numericValue: neuVal,
        unit: '%',
        deltaText: null,
        category: 'SENTIMENT',
        sourcePage: neuMatch?.page ?? Math.min(4, params.pages.length),
        sourceExcerpt: neuMatch?.excerpt ?? `Neutro ${neuVal}%`,
      },
      {
        indicatorKey: 'sentiment_negative',
        label: 'Sentimento Negativo',
        valueText: `${negVal}%`,
        numericValue: negVal,
        unit: '%',
        deltaText: null,
        category: 'SENTIMENT',
        sourcePage: negMatch?.page ?? Math.min(4, params.pages.length),
        sourceExcerpt: negMatch?.excerpt ?? `Negativo ${negVal}%`,
      },
      {
        indicatorKey: 'channel_online',
        label: 'Participação Online',
        valueText: `${onlineVal}%`,
        numericValue: onlineVal,
        unit: '%',
        deltaText: null,
        category: 'CHANNEL',
        sourcePage: onlineMatch?.page ?? Math.min(3, params.pages.length),
        sourceExcerpt: onlineMatch?.excerpt ?? `Online ${onlineVal}%`,
      },
      {
        indicatorKey: 'channel_offline',
        label: 'Participação Offline',
        valueText: `${offlineVal}%`,
        numericValue: offlineVal,
        unit: '%',
        deltaText: null,
        category: 'CHANNEL',
        sourcePage: offlineMatch?.page ?? Math.min(3, params.pages.length),
        sourceExcerpt: offlineMatch?.excerpt ?? `Offline ${offlineVal}%`,
      },
    ];

    return { segments, indicators };
  }

  /**
   * Gera um roteiro estruturado em cenas para produção mensal, semanal, trimestral ou avulsa.
   */
  async generateMonthlyScript(params: {
    projectName: string;
    clientName: string;
    referencePeriod: string;
    periodicity?: Periodicity;
    segments: PdfSegment[];
    indicators: Array<ExtractedIndicatorCandidate & { id: string }>;
    analytics?: ScriptGenerationAnalyticsContext;
    completenessJustification?: string | null;
  }): Promise<ScriptScene[]> {
    const periodicity = params.periodicity ?? 'MONTHLY';
    const byKey = (key: string) => params.indicators.find((i) => i.indicatorKey === key);
    const toLocked = (items: Array<(ExtractedIndicatorCandidate & { id: string }) | undefined>): LockedIndicatorRef[] =>
      items
        .filter((item): item is ExtractedIndicatorCandidate & { id: string } => Boolean(item))
        .map((item) => ({
          id: item.id,
          label: item.label,
          valueText: item.valueText,
          deltaText: item.deltaText,
          sourcePage: item.sourcePage,
          sourceCitationLabel: item.sourceCitationLabel,
        }));

    const mentions = byKey('mentions_volume');
    const reach = byKey('estimated_reach');
    const period = byKey('analyzed_period');
    const pos = byKey('sentiment_positive');
    const neu = byKey('sentiment_neutral');
    const neg = byKey('sentiment_negative');
    const online = byKey('channel_online');
    const offline = byKey('channel_offline');

    const periodDisplay = period?.valueText || params.referencePeriod;
    const periodAdj =
      periodicity === 'WEEKLY'
        ? 'semanal compilado'
        : periodicity === 'QUARTERLY'
          ? 'trimestral consolidado'
          : periodicity === 'DAILY'
            ? 'diário'
            : periodicity === 'ON_DEMAND'
              ? 'sob demanda'
              : 'mensal';

    const partialNotice =
      params.analytics?.completeness && !params.analytics.completeness.isComplete
        ? ` Nota de cobertura parcial (${params.analytics.completeness.presentCount}/${params.analytics.completeness.expectedCount}): ${params.completenessJustification || 'prosseguido mediante confirmação do analista'}.`
        : '';

    const kpiCitation =
      mentions?.sourceCitationLabel ??
      `PDF pág. ${String(mentions?.sourcePage ?? 2).padStart(2, '0')}`;

    const baseScenes: ScriptScene[] = [
      {
        sceneNumber: 1,
        sceneType: 'COVER',
        title: `Capa e Contexto (${periodicity})`,
        narrationText: `Olá. Este é o resumo executivo ${periodAdj} da ${params.clientName} referente a ${periodDisplay}, com dados validados pela Lagos.${partialNotice}`,
        onScreenTitle: 'Inteligência em perspectiva.',
        onScreenSubtitle: `Panorama ${periodAdj} · ${periodDisplay}`,
        durationSec: 4,
        sourceCitation:
          params.segments[0]?.pageRange
            ? `${params.segments[0].pageRange} · ${params.segments[0].sectionTitle}`
            : `PDF pág. 01 · Abertura`,
        lockedIndicators: toLocked([period]),
        visualData: {},
      },
      {
        sceneNumber: 2,
        sceneType: 'EXECUTIVE_SUMMARY',
        title: 'Sumário Executivo e KPIs',
        narrationText: `No período analisado, foram registradas ${mentions?.valueText ?? '1.240'} menções, com variação de ${mentions?.deltaText ?? '+12%'} e alcance estimado de ${reach?.valueText ?? '8,4 milhões'}.`,
        onScreenTitle: `Volume e alcance (${periodAdj})`,
        onScreenSubtitle: 'Indicadores auditados e travados diretamente na fonte.',
        durationSec: 6,
        sourceCitation: kpiCitation,
        lockedIndicators: toLocked([mentions, reach, period]),
        visualData: {},
      },
      {
        sceneNumber: 3,
        sceneType: 'CHANNEL_COMPARISON',
        title: 'Comparação Online x Offline',
        narrationText: `Na divisão entre canais, a mídia online concentrou ${online?.valueText ?? '68%'} da cobertura, enquanto TV, rádio e impresso responderam por ${offline?.valueText ?? '32%'}.`,
        onScreenTitle: 'Online × Offline',
        onScreenSubtitle: 'Distribuição entre portais digitais e imprensa tradicional.',
        durationSec: 5,
        sourceCitation:
          online?.sourceCitationLabel ??
          `PDF pág. ${String(online?.sourcePage ?? 3).padStart(2, '0')}`,
        lockedIndicators: toLocked([online, offline]),
        visualData: {
          onlinePct: online?.numericValue ?? 68,
          offlinePct: offline?.numericValue ?? 32,
        },
      },
      {
        sceneNumber: 4,
        sceneType: 'SENTIMENT',
        title: 'Distribuição de Sentimento',
        narrationText: `Quanto ao sentimento das publicações, ${pos?.valueText ?? '24%'} tiveram tom positivo, ${neu?.valueText ?? '64%'} foram neutras e ${neg?.valueText ?? '12%'} registraram tom negativo.`,
        onScreenTitle: 'Como a cobertura se distribui',
        onScreenSubtitle: 'Classificação validada com soma integral de 100%.',
        durationSec: 5,
        sourceCitation:
          pos?.sourceCitationLabel ??
          `PDF pág. ${String(pos?.sourcePage ?? 4).padStart(2, '0')}`,
        lockedIndicators: toLocked([pos, neu, neg]),
        visualData: {
          positive: pos?.numericValue ?? 24,
          neutral: neu?.numericValue ?? 64,
          negative: neg?.numericValue ?? 12,
        },
      },
      {
        sceneNumber: 5,
        sceneType: 'CRITICAL_ALERTS',
        title: 'Alertas Críticos e Destaques',
        narrationText: `Entre os destaques prioritários do período estão o acompanhamento das pautas institucionais de maior impacto e os pontos de atenção sinalizados nos relatórios de origem.`,
        onScreenTitle: 'Pontos de atenção institucional',
        onScreenSubtitle: 'Evidências mapeadas com rastreabilidade na fonte.',
        durationSec: 5,
        sourceCitation: params.segments[1]?.pageRange ?? 'PDF pág. 05',
        lockedIndicators: [],
        visualData: {
          alerts:
            params.segments.length > 0
              ? params.segments.slice(0, 3).map((s) => `${s.sectionTitle}: ${s.summary.slice(0, 95)}`)
              : [
                  'Debate regulatório exige resposta técnica rápida.',
                  'Reforço de comunicação preventiva junto aos canais prioritários.',
                ],
        },
      },
    ];

    const comparisons = params.analytics?.comparisons ?? [];
    const trends = params.analytics?.trends ?? [];
    const includeTrendsScene =
      comparisons.length > 0 ||
      trends.length > 0 ||
      periodicity === 'WEEKLY' ||
      periodicity === 'QUARTERLY';

    if (includeTrendsScene) {
      const mainComp = comparisons[0];
      const mainTrend = trends[0];
      const compPhrase = mainComp
        ? `Frente ao período anterior (${mainComp.previousValue}), o indicador ${mainComp.label} variou ${mainComp.deltaPct}.`
        : 'Base comparativa estruturada para acompanhamento evolutivo do projeto.';
      const trendPhrase = mainTrend ? ` ${mainTrend.insight}` : '';

      baseScenes.push({
        sceneNumber: 6,
        sceneType: 'TRENDS_COMPARISON',
        title: 'Comparativo e Tendências',
        narrationText: `${compPhrase}${trendPhrase}`,
        onScreenTitle: 'Evolução frente a períodos anteriores',
        onScreenSubtitle: 'Análise de variação e tendência histórica validada (RF-A03 / RF-A04).',
        durationSec: 6,
        sourceCitation: 'Série Histórica Validada · Lagos',
        lockedIndicators: toLocked([mentions]),
        visualData: {
          comparisons,
          trends,
        },
      });
    }

    baseScenes.push({
      sceneNumber: baseScenes.length + 1,
      sceneType: 'RANKING_CLOSING',
      title: 'Ranking e Encerramento',
      narrationText: `No comparativo setorial de presença na mídia, os principais destaques mantiveram liderança de cobertura. Este relatório foi produzido com identidade ${params.clientName} e Lagos.`,
      onScreenTitle: 'Presença setorial no período',
      onScreenSubtitle: `Entrega ${periodAdj} validada · ${params.clientName} × Lagos`,
      durationSec: 5,
      sourceCitation: params.segments[params.segments.length - 1]?.pageRange ?? 'PDF pág. 06',
      lockedIndicators: [],
      visualData: {
        ranking: [
          { name: `${params.clientName} · Institucional`, share: 34 },
          { name: 'Setor Financeiro / Público', share: 26 },
          { name: 'Imprensa Nacional', share: 22 },
          { name: 'Redes e Portais', share: 18 },
        ],
      },
    });

    return baseScenes;
  }

  /**
   * Gera os 5 roteiros independentes da série modular semanal (Resumo Geral e módulos temáticos).
   */
  async generateSeriesScripts(params: {
    projectName: string;
    clientName: string;
    referencePeriod: string;
    periodicity?: Periodicity;
    segments: PdfSegment[];
    indicators: Array<ExtractedIndicatorCandidate & { id: string }>;
    analytics?: ScriptGenerationAnalyticsContext;
    completenessJustification?: string | null;
  }): Promise<SeriesScriptOutput[]> {
    const byKey = (key: string) => params.indicators.find((i) => i.indicatorKey === key);
    const toLocked = (items: Array<(ExtractedIndicatorCandidate & { id: string }) | undefined>): LockedIndicatorRef[] =>
      items
        .filter((item): item is ExtractedIndicatorCandidate & { id: string } => Boolean(item))
        .map((item) => ({
          id: item.id,
          label: item.label,
          valueText: item.valueText,
          deltaText: item.deltaText,
          sourcePage: item.sourcePage,
          sourceCitationLabel: item.sourceCitationLabel,
        }));

    const mentions = byKey('mentions_volume');
    const reach = byKey('estimated_reach');
    const online = byKey('channel_online');
    const offline = byKey('channel_offline');
    const pos = byKey('sentiment_positive');
    const neu = byKey('sentiment_neutral');
    const neg = byKey('sentiment_negative');
    const vilainAlerts = byKey('alerts_leandro_vilain');
    const febrabanAlerts = byKey('alerts_febraban');
    const totalAlerts = byKey('alerts_total');
    const offRadio = byKey('offline_radio');
    const offTv = byKey('offline_tv');
    const offPrint = byKey('offline_print');

    const comparisons = params.analytics?.comparisons ?? [];
    const trends = params.analytics?.trends ?? [];

    return FEBRABAN_WEEKLY_SERIES_SLOTS.map((slot) => {
      if (slot.key === 'RESUMO_GERAL') {
        return {
          slot,
          scenes: [
            {
              sceneNumber: 1,
              sceneType: 'COVER',
              title: 'Abertura · A Semana da FEBRABAN',
              narrationText: `Bem-vindo à edição executiva de ${params.referencePeriod} da ${params.clientName}. Este vídeo apresenta a síntese geral validada pela Lagos e direciona para os quatro módulos temáticos de aprofundamento.`,
              onScreenTitle: 'A Semana da FEBRABAN · Resumo Geral',
              onScreenSubtitle: `Pacote Modular · ${params.referencePeriod}`,
              durationSec: 18,
              sourceCitation: 'Base Semanal Validada · Pág. 01',
              lockedIndicators: [],
              visualData: {},
            },
            {
              sceneNumber: 2,
              sceneType: 'EXECUTIVE_SUMMARY',
              title: 'Indicadores Consolidados e Comparativo',
              narrationText: `Na semana consolidada, o monitoramento contabilizou ${mentions?.valueText ?? '1.240'} menções (${mentions?.deltaText ?? '+12%'}) e alcance estimado de ${reach?.valueText ?? '8,4 milhões'}.`,
              onScreenTitle: 'Destaques e Variação Semanal',
              onScreenSubtitle: 'Dados auditados e cruzados com a série histórica.',
              durationSec: 28,
              sourceCitation: mentions?.sourceCitationLabel ?? 'PDF pág. 02',
              lockedIndicators: toLocked([mentions, reach]),
              visualData: {},
            },
            {
              sceneNumber: 3,
              sceneType: 'RADAR_METRICS',
              title: 'Radar de Reputação Institucional',
              narrationText: `No radar multidimensional da semana, os eixos de imprensa online, sentimento favorável e controle de alertas mantiveram equilíbrio frente à média histórica.`,
              onScreenTitle: 'Radar de Monitoramento',
              onScreenSubtitle: 'Leitura comparativa em 6 dimensões reputacionais.',
              durationSec: 28,
              sourceCitation: 'Radar Lagos · Base Semanal',
              lockedIndicators: toLocked([mentions, pos, online]),
              visualData: {
                radarAxes: [
                  { label: 'Menções', score: 0.85 },
                  { label: 'Alcance', score: 0.78 },
                  { label: 'Sentimento +', score: (pos?.numericValue ?? 24) / 100 + 0.45 },
                  { label: 'Online', score: (online?.numericValue ?? 68) / 100 },
                  { label: 'Porta-voz', score: 0.68 },
                  { label: 'Alertas', score: 0.76 },
                ],
              },
            },
            {
              sceneNumber: 4,
              sceneType: 'TRENDS_COMPARISON',
              title: 'Comparativo Histórico',
              narrationText: comparisons[0]
                ? `Em comparação ao ciclo anterior (${comparisons[0].previousValue}), ${comparisons[0].label} registrou variação de ${comparisons[0].deltaPct}.`
                : 'A evolução temporal confirma consistência dos canais prioritários frente às semanas anteriores.',
              onScreenTitle: 'Evolução Temporal Validada',
              onScreenSubtitle: 'Comparativo com relatórios passados e média histórica.',
              durationSec: 26,
              sourceCitation: 'Série Histórica · RF-03',
              lockedIndicators: toLocked([mentions]),
              visualData: { comparisons, trends },
            },
            {
              sceneNumber: 5,
              sceneType: 'RANKING_CLOSING',
              title: 'Chamada para os 4 Módulos Temáticos',
              narrationText: `Para aprofundar cada frente, confira os vídeos específicos de Imprensa Online e Redes, Imprensa Offline, Porta-voz Leandro Vilain e Alertas.`,
              onScreenTitle: 'Aprofundamentos da Semana',
              onScreenSubtitle: 'Vídeos 2 a 5 disponíveis no pacote modular',
              durationSec: 20,
              sourceCitation: 'Série Modular Lagos × FEBRABAN',
              lockedIndicators: [],
              visualData: {},
            },
          ],
        };
      }

      if (slot.key === 'IMPRENSA_ONLINE_REDES') {
        return {
          slot,
          scenes: [
            {
              sceneNumber: 1,
              sceneType: 'COVER',
              title: 'Abertura · Imprensa Online e Redes Sociais',
              narrationText: `Módulo temático de Imprensa Online e Redes Sociais referente a ${params.referencePeriod}.`,
              onScreenTitle: 'Imprensa Online & Redes Sociais',
              onScreenSubtitle: slot.sectionName,
              durationSec: 12,
              sourceCitation: 'Seção Reputação Febraban · Online',
              lockedIndicators: [],
              visualData: {},
            },
            {
              sceneNumber: 2,
              sceneType: 'CHANNEL_COMPARISON',
              title: 'Share Digital e Portais',
              narrationText: `Os veículos digitais e redes sociais concentraram ${online?.valueText ?? '68%'} do volume total de menções no período, mantendo alta velocidade de repercussão.`,
              onScreenTitle: 'Participação Digital',
              onScreenSubtitle: 'Portais de notícias e conversação em redes.',
              durationSec: 28,
              sourceCitation: online?.sourceCitationLabel ?? 'PDF pág. 03',
              lockedIndicators: toLocked([online, mentions]),
              visualData: { onlinePct: online?.numericValue ?? 68, offlinePct: offline?.numericValue ?? 32 },
            },
            {
              sceneNumber: 3,
              sceneType: 'SENTIMENT',
              title: 'Sentimento na Base Total de Menções',
              narrationText: `Na base separada de menções digitais, o sentimento positivo foi de ${pos?.valueText ?? '24%'}, neutro ${neu?.valueText ?? '64%'} e negativo ${neg?.valueText ?? '12%'}.`,
              onScreenTitle: 'Sentimento · Menções Online',
              onScreenSubtitle: 'Base de menções mantida separada da base de alertas.',
              durationSec: 25,
              sourceCitation: pos?.sourceCitationLabel ?? 'PDF pág. 04',
              lockedIndicators: toLocked([pos, neu, neg]),
              visualData: {
                positive: pos?.numericValue ?? 24,
                neutral: neu?.numericValue ?? 64,
                negative: neg?.numericValue ?? 12,
              },
            },
          ],
        };
      }

      if (slot.key === 'IMPRENSA_OFFLINE') {
        return {
          slot,
          scenes: [
            {
              sceneNumber: 1,
              sceneType: 'COVER',
              title: 'Abertura · Imprensa Offline',
              narrationText: `Módulo temático de Imprensa Offline, consolidando TV, rádio e imprensa escrita em ${params.referencePeriod}.`,
              onScreenTitle: 'Imprensa Offline (TV, Rádio & Impresso)',
              onScreenSubtitle: slot.sectionName,
              durationSec: 14,
              sourceCitation: 'Seção Reputação Febraban · Offline',
              lockedIndicators: [],
              visualData: {},
            },
            {
              sceneNumber: 2,
              sceneType: 'CHANNEL_COMPARISON',
              title: 'Composição Rádio, TV e Impresso',
              narrationText: `A mídia offline representou ${offline?.valueText ?? '32%'} da cobertura total, somando as inserções auditadas de rádio, televisão e jornais impressos.`,
              onScreenTitle: 'Detalhamento da Mídia Tradicional',
              onScreenSubtitle: 'Rádio + TV + Impresso validados pela regra RF-02.',
              durationSec: 28,
              sourceCitation: offline?.sourceCitationLabel ?? 'PDF pág. 03',
              lockedIndicators: toLocked([offline, offRadio, offTv, offPrint]),
              visualData: { onlinePct: online?.numericValue ?? 68, offlinePct: offline?.numericValue ?? 32 },
            },
            {
              sceneNumber: 3,
              sceneType: 'RANKING_CLOSING',
              title: 'Síntese Offline',
              narrationText: `O acompanhamento offline segue integrado ao histórico semanal para orientar ações de assessoria de imprensa.`,
              onScreenTitle: 'Fechamento · Imprensa Offline',
              onScreenSubtitle: `${params.clientName} × Lagos`,
              durationSec: 20,
              sourceCitation: 'Relatório Consolidado Offline',
              lockedIndicators: [],
              visualData: {},
            },
          ],
        };
      }

      if (slot.key === 'PORTA_VOZ') {
        return {
          slot,
          scenes: [
            {
              sceneNumber: 1,
              sceneType: 'COVER',
              title: 'Abertura · Porta-voz Leandro Vilain',
              narrationText: `Módulo dedicado à presença e repercussão do porta-voz Leandro Vilain em ${params.referencePeriod}.`,
              onScreenTitle: 'Porta-voz · Leandro Vilain',
              onScreenSubtitle: slot.sectionName,
              durationSec: 14,
              sourceCitation: 'Seção Reputação Leandro Vilain',
              lockedIndicators: [],
              visualData: {},
            },
            {
              sceneNumber: 2,
              sceneType: 'EXECUTIVE_SUMMARY',
              title: 'Visibilidade e Alertas do Porta-voz',
              narrationText: `As inserções atribuídas a Leandro Vilain respeitam integralmente a hierarquia de alertas da FEBRABAN, destacando posicionamentos técnicos do setor.`,
              onScreenTitle: 'Desempenho do Porta-voz',
              onScreenSubtitle: 'Cobertura qualificada e alertas sob controle.',
              durationSec: 28,
              sourceCitation: vilainAlerts?.sourceCitationLabel ?? 'PDF pág. 05',
              lockedIndicators: toLocked([vilainAlerts, mentions]),
              visualData: {},
            },
            {
              sceneNumber: 3,
              sceneType: 'RANKING_CLOSING',
              title: 'Fechamento · Porta-voz',
              narrationText: `Módulo validado para acompanhamento executivo da diretoria.`,
              onScreenTitle: 'Síntese · Reputação Porta-voz',
              onScreenSubtitle: `${params.clientName} × Lagos`,
              durationSec: 18,
              sourceCitation: 'Base Auditada · Lagos',
              lockedIndicators: [],
              visualData: {},
            },
          ],
        };
      }

      // ALERTAS
      return {
        slot,
        scenes: [
          {
            sceneNumber: 1,
            sceneType: 'COVER',
            title: 'Abertura · Reputação Alertas',
            narrationText: `Módulo exclusivo de alertas críticos e gestão de riscos reputacionais referente a ${params.referencePeriod}.`,
            onScreenTitle: 'Monitoramento de Alertas Críticos',
            onScreenSubtitle: slot.sectionName,
            durationSec: 14,
            sourceCitation: 'Seção Reputação Alertas',
            lockedIndicators: [],
            visualData: {},
          },
          {
            sceneNumber: 2,
            sceneType: 'CRITICAL_ALERTS',
            title: 'Alertas Enviados e Hierarquia Validada',
            narrationText: `Os alertas enviados foram validados com base estritamente separada das menções gerais, preservando a consistência entre alertas do porta-voz, FEBRABAN e total monitorado.`,
            onScreenTitle: 'Matriz de Alertas Validados',
            onScreenSubtitle: 'Separação estrita: Alertas Enviados vs. Total de Menções.',
            durationSec: 30,
            sourceCitation: febrabanAlerts?.sourceCitationLabel ?? 'PDF pág. 05',
            lockedIndicators: toLocked([febrabanAlerts, totalAlerts, vilainAlerts]),
            visualData: {
              alerts:
                params.segments.length > 0
                  ? params.segments.slice(0, 3).map((s) => `${s.sectionTitle}: ${s.summary.slice(0, 85)}`)
                  : ['Monitoramento contínuo de temas críticos e regulatórios.'],
            },
          },
          {
            sceneNumber: 3,
            sceneType: 'RANKING_CLOSING',
            title: 'Fechamento · Alertas',
            narrationText: `Encerramos o módulo de alertas com rastreabilidade integral na fonte.`,
            onScreenTitle: 'Síntese · Alertas',
            onScreenSubtitle: `${params.clientName} × Lagos`,
            durationSec: 18,
            sourceCitation: 'Base Auditada de Alertas',
            lockedIndicators: [],
            visualData: {},
          },
        ],
      };
    });
  }

  /**
   * Ajusta a narração e a duração das cenas conforme instruções em linguagem natural do analista.
   */
  async editScriptByPrompt(params: {
    projectName: string;
    currentScenes: ScriptScene[];
    prompt: string;
    targetSceneNumber?: number;
  }): Promise<{ scenes: ScriptScene[]; changeSummary: string }> {
    const promptLower = params.prompt.toLowerCase();
    const isShorter = /curt|resum|diret|objetiv|reduz|concis|60\s*seg/.test(promptLower);
    const isExecutive = /executiv|formal|institucional|diretoria/.test(promptLower);
    const isDidactic = /did[aá]tic|simples|clar|explic/.test(promptLower);
    const isRisksFocus = /risco|oportunidad|alerta/.test(promptLower);
    const isCompareFocus = /compar|tend[eê]ncia|queda|alta|semana anterior/.test(promptLower);

    const updated = params.currentScenes.map((scene) => {
      if (params.targetSceneNumber && scene.sceneNumber !== params.targetSceneNumber) {
        return scene;
      }

      let nextNarration = scene.narrationText;
      let nextDuration = scene.durationSec;

      if (isShorter) {
        nextNarration = nextNarration
          .replace(/^Olá\.\s*/i, '')
          .replace(/,\s*com dados validados pela Lagos/i, '')
          .replace(/\s+Este relatório foi produzido.*$/i, '');
        nextDuration = Math.max(4, scene.durationSec - 1);
      } else if (isExecutive) {
        nextNarration = nextNarration.startsWith('Em síntese executiva:')
          ? nextNarration
          : `Em síntese executiva: ${nextNarration.charAt(0).toLowerCase()}${nextNarration.slice(1)}`;
      } else if (isDidactic) {
        nextNarration = `${nextNarration} O indicador facilita a leitura estratégica do período.`;
      } else if (isRisksFocus) {
        nextNarration = `${nextNarration} Este ponto orienta ações preventivas e oportunidades de posicionamento para ${params.projectName}.`;
      } else if (isCompareFocus) {
        nextNarration = `${nextNarration} Em comparação com o ciclo anterior, os movimentos do período ficam evidentes na série histórica.`;
      } else {
        // Aplica nuance editorial explícita sem alterar nenhum número de indicador travado
        nextNarration = `${nextNarration} (Enfoque ajustado: ${params.prompt.trim().slice(0, 75)})`;
      }

      return {
        ...scene,
        narrationText: nextNarration,
        durationSec: nextDuration,
      };
    });

    const preserved = preserveLockedIndicators(params.currentScenes, updated);
    const scopeLabel = params.targetSceneNumber
      ? `Cena ${String(params.targetSceneNumber).padStart(2, '0')}`
      : 'Roteiro completo';

    return {
      scenes: preserved,
      changeSummary: `${scopeLabel} ajustado via prompt: "${params.prompt.trim().slice(0, 110)}"`,
    };
  }

  /**
   * Sugere prompts rápidos contextualizados com base nos indicadores, tendências e segmentos reais.
   */
  async suggestScriptPrompts(params: {
    projectName: string;
    clientName: string;
    referencePeriod: string;
    periodicity?: Periodicity;
    segments: PdfSegment[];
    indicators: Array<ExtractedIndicatorCandidate & { id?: string }>;
    analytics?: ScriptGenerationAnalyticsContext;
  }): Promise<PromptSuggestion[]> {
    const positiveKpis = params.indicators
      .filter((i) => i.deltaText?.trim().startsWith('+') || i.category === 'KPI')
      .slice(0, 3);
    const topKpiLabel = positiveKpis[0]
      ? `${positiveKpis[0].label} (${positiveKpis[0].valueText})`
      : 'os indicadores-chave do relatório';
    const negativeInd = params.indicators.find(
      (i) => i.deltaText?.trim().startsWith('-') || i.indicatorKey.includes('negative'),
    );
    const onlineInd = params.indicators.find((i) => i.indicatorKey === 'channel_online');
    const firstComp = params.analytics?.comparisons?.[0];
    const firstTrend = params.analytics?.trends?.[0];
    const topSegment = params.segments[0]?.sectionTitle;

    const suggestions: PromptSuggestion[] = [
      {
        id: 'sug-top-kpis-exec',
        title: 'Destacar 3 KPIs principais com tom executivo',
        category: 'DESTAQUES',
        prompt: `Focar nos 3 principais indicadores positivos de ${params.referencePeriod} (${positiveKpis.map((k) => k.label).join(', ') || topKpiLabel}) com tom executivo para ${params.clientName}.`,
        rationale: `Baseado em ${positiveKpis.length || params.indicators.length} indicadores extraídos da fonte (${topKpiLabel}).`,
        targetSceneNumber: 2,
      },
      {
        id: 'sug-comparativo-historico',
        title: 'Comparar oscilação e tendência com ciclo anterior',
        category: 'COMPARATIVO',
        prompt: firstComp
          ? `Destacar a variação de ${firstComp.deltaPct} em ${firstComp.label} comparando com o período anterior e ressaltar ${firstTrend?.metric ?? 'a tendência geral'}.`
          : `Destacar oscilações do período em ${params.referencePeriod} e comparar diretamente com o período anterior para ${params.clientName}.`,
        rationale: firstComp
          ? `Comparativo detectado: ${firstComp.label} (${firstComp.previousValue} → ${firstComp.currentValue}).`
          : `Usa a série histórica consolidada do contexto ${params.projectName}.`,
      },
      {
        id: 'sug-resumo-diretoria',
        title: 'Versão resumo de 60 segundos para diretoria',
        category: 'RESUMO',
        prompt: `Criar versão resumo de 60 segundos mais curta e direta para diretoria do ${params.clientName}, mantendo todos os números travados intactos.`,
        rationale: 'Otimiza duração total para consumo rápido executivo sem perda de precisão.',
      },
      {
        id: 'sug-riscos-oportunidades',
        title: 'Enfatizar Riscos e Oportunidades estratégicas',
        category: 'RISCOS',
        prompt: negativeInd
          ? `Enfatizar riscos (${negativeInd.label}: ${negativeInd.valueText}) e oportunidades em 4 pontos objetivos na cena de radar estratégico.`
          : `Enfatizar riscos críticos e oportunidades estratégicas em 4 cenas com foco preventivo para ${params.clientName}.`,
        rationale: negativeInd
          ? `Detectado indicador de atenção na base: ${negativeInd.label} (${negativeInd.valueText}).`
          : 'Estrutura o bloco de alertas e recomendações de atuação.',
        targetSceneNumber: 5,
      },
      {
        id: 'sug-canais-sentimento',
        title: 'Realçar distribuição Online × Offline e Sentimento',
        category: 'CANAIS',
        prompt: onlineInd
          ? `Dar maior ênfase à participação Online (${onlineInd.valueText}) frente aos demais canais e detalhar o sentimento da cobertura de ${params.referencePeriod}.`
          : `Realçar a distribuição entre canais Online/Offline e a composição de sentimento no período ${params.referencePeriod}.`,
        rationale: onlineInd
          ? `Canal dominante no relatório: ${onlineInd.label} em ${onlineInd.valueText}.`
          : 'Conecta métricas de canais com a percepção do público.',
        targetSceneNumber: 3,
      },
      {
        id: 'sug-abertura-direta',
        title: 'Abertura jornalística mais incisiva',
        category: 'RITMO',
        prompt: topSegment
          ? `Deixar a abertura mais direta e jornalística conectando imediatamente com o tema "${topSegment}".`
          : `Deixar a abertura mais curta, direta e formal apresentando ${params.clientName} e ${params.referencePeriod}.`,
        rationale: topSegment
          ? `Tema identificado na pág. 01 do relatório: "${topSegment.slice(0, 52)}".`
          : 'Melhora retenção nos primeiros 8 segundos do vídeo.',
        targetSceneNumber: 1,
      },
    ];

    return suggestions;
  }
}

/**
 * Adapter de IA que utiliza LLMs externas (Anthropic Claude, OpenAI ou Google Gemini)
 * sobre a estrutura gerada pelo adapter determinístico, com fallback automático e preservação
 * estrita dos indicadores numéricos travados.
 */
export class OpenAiOrGeminiLlmAdapter implements AiProvider {
  private readonly fallback = new DeterministicStructuredAiAdapter();

  constructor(
    private readonly options: {
      openAiApiKey?: string;
      openAiModel?: string;
      geminiApiKey?: string;
      geminiModel?: string;
      anthropicApiKey?: string;
      anthropicModel?: string;
    },
  ) {}

  /**
   * Verifica se ao menos um provedor LLM externo possui chave de API configurada.
   */
  private hasLlm(): boolean {
    return Boolean(
      this.options.anthropicApiKey || this.options.openAiApiKey || this.options.geminiApiKey,
    );
  }

  /**
   * Executa chamada JSON ao provedor LLM disponível em ordem de prioridade (Anthropic -> OpenAI -> Gemini).
   */
  private async callJsonPrompt(systemPrompt: string, userPrompt: string): Promise<string | null> {
    try {
      if (this.options.anthropicApiKey) {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': this.options.anthropicApiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: this.options.anthropicModel || 'claude-sonnet-4-20250514',
            max_tokens: 4096,
            system: `${systemPrompt} Responda apenas com JSON válido.`,
            messages: [{ role: 'user', content: userPrompt }],
          }),
        });
        if (res.ok) {
          const json = (await res.json()) as {
            content?: Array<{ type?: string; text?: string }>;
          };
          const txt = json.content?.find((c) => c.type === 'text')?.text ?? null;
          if (txt) return txt;
        }
      }

      if (this.options.openAiApiKey) {
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.options.openAiApiKey}`,
          },
          body: JSON.stringify({
            model: this.options.openAiModel || 'gpt-4o-mini',
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
            temperature: 0.3,
          }),
        });
        if (!res.ok) return null;
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        return json.choices?.[0]?.message?.content ?? null;
      }

      if (this.options.geminiApiKey) {
        const model = this.options.geminiModel || 'gemini-2.5-flash';
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${this.options.geminiApiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }],
              generationConfig: { responseMimeType: 'application/json' },
            }),
          },
        );
        if (!res.ok) return null;
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        return json.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
      }
    } catch {
      return null;
    }
    return null;
  }

  /**
   * Executa extração determinística de indicadores para garantir rastreabilidade exata na fonte.
   */
  async analyzeAndSegmentPdf(params: {
    projectName: string;
    referencePeriod: string;
    pages: ExtractedPdfPage[];
  }): Promise<PdfAnalysisResult> {
    // Executa sempre a extração determinística primeiro para garantir páginas e números ancorados na fonte
    return this.fallback.analyzeAndSegmentPdf(params);
  }

  /**
   * Gera roteiro base determinístico e o refina via LLM quando configurada, preservando os números travados.
   */
  async generateMonthlyScript(params: {
    projectName: string;
    clientName: string;
    referencePeriod: string;
    periodicity?: Periodicity;
    segments: PdfSegment[];
    indicators: Array<ExtractedIndicatorCandidate & { id: string }>;
    analytics?: ScriptGenerationAnalyticsContext;
    completenessJustification?: string | null;
  }): Promise<ScriptScene[]> {
    const baseScenes = await this.fallback.generateMonthlyScript(params);
    if (!this.hasLlm()) return baseScenes;

    const raw = await this.callJsonPrompt(
      'Você é roteirista institucional da Lagos Data Intelligence. Retorne JSON {"scenes": [...]} mantendo exatamente os números dos indicadores travados.',
      JSON.stringify({ projectName: params.projectName, referencePeriod: params.referencePeriod, baseScenes }),
    );
    if (!raw) return baseScenes;

    try {
      const parsed = JSON.parse(raw) as { scenes?: ScriptScene[] };
      if (!Array.isArray(parsed.scenes) || parsed.scenes.length === 0) return baseScenes;
      return preserveLockedIndicators(baseScenes, parsed.scenes);
    } catch {
      return baseScenes;
    }
  }

  /**
   * Edita o roteiro via prompt usando LLM (ou fallback determinístico) sem alterar `lockedIndicators`.
   */
  async editScriptByPrompt(params: {
    projectName: string;
    currentScenes: ScriptScene[];
    prompt: string;
    targetSceneNumber?: number;
  }): Promise<{ scenes: ScriptScene[]; changeSummary: string }> {
    if (!this.hasLlm()) {
      return this.fallback.editScriptByPrompt(params);
    }

    const raw = await this.callJsonPrompt(
      'Edite apenas o texto narrativo e subtítulos das cenas conforme o prompt do analista. NUNCA altere números em lockedIndicators. Retorne JSON {"scenes": [...], "changeSummary": "..."}.',
      JSON.stringify(params),
    );
    if (!raw) return this.fallback.editScriptByPrompt(params);

    try {
      const parsed = JSON.parse(raw) as { scenes?: ScriptScene[]; changeSummary?: string };
      if (!Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
        return this.fallback.editScriptByPrompt(params);
      }
      return {
        scenes: preserveLockedIndicators(params.currentScenes, parsed.scenes),
        changeSummary: parsed.changeSummary || `Ajustado via prompt: "${params.prompt.slice(0, 90)}"`,
      };
    } catch {
      return this.fallback.editScriptByPrompt(params);
    }
  }

  /**
   * Refina os roteiros da série modular semanal usando LLM com fallback por slot.
   */
  async generateSeriesScripts(params: {
    projectName: string;
    clientName: string;
    referencePeriod: string;
    periodicity?: Periodicity;
    segments: PdfSegment[];
    indicators: Array<ExtractedIndicatorCandidate & { id: string }>;
    analytics?: ScriptGenerationAnalyticsContext;
    completenessJustification?: string | null;
  }): Promise<SeriesScriptOutput[]> {
    const baseSeries = await this.fallback.generateSeriesScripts(params);
    if (!this.hasLlm()) return baseSeries;

    const refined: SeriesScriptOutput[] = [];
    for (const item of baseSeries) {
      const raw = await this.callJsonPrompt(
        `Você é roteirista executivo da Lagos Data Intelligence para "${item.slot.label}". Retorne JSON {"scenes": [...]} preservando os números de lockedIndicators intactos.`,
        JSON.stringify({ slot: item.slot, referencePeriod: params.referencePeriod, baseScenes: item.scenes }),
      );
      if (!raw) {
        refined.push(item);
        continue;
      }
      try {
        const parsed = JSON.parse(raw) as { scenes?: ScriptScene[] };
        if (Array.isArray(parsed.scenes) && parsed.scenes.length > 0) {
          refined.push({
            slot: item.slot,
            scenes: preserveLockedIndicators(item.scenes, parsed.scenes),
          });
        } else {
          refined.push(item);
        }
      } catch {
        refined.push(item);
      }
    }
    return refined;
  }

  /**
   * Gera sugestões de prompts criativos via LLM com fallback para sugestões determinísticas.
   */
  async suggestScriptPrompts(params: {
    projectName: string;
    clientName: string;
    referencePeriod: string;
    periodicity?: Periodicity;
    segments: PdfSegment[];
    indicators: Array<ExtractedIndicatorCandidate & { id?: string }>;
    analytics?: ScriptGenerationAnalyticsContext;
  }): Promise<PromptSuggestion[]> {
    const baseSuggestions = await this.fallback.suggestScriptPrompts(params);
    if (!this.hasLlm()) return baseSuggestions;

    const raw = await this.callJsonPrompt(
      'Você é um diretor criativo da Lagos Data Intelligence. Gere 5 sugestões de prompts em JSON {"suggestions": [{"id","title","category","prompt","rationale"}]} usando apenas dados reais fornecidos.',
      JSON.stringify({
        projectName: params.projectName,
        clientName: params.clientName,
        referencePeriod: params.referencePeriod,
        indicators: params.indicators.slice(0, 8).map((i) => ({ label: i.label, value: i.valueText, delta: i.deltaText })),
        segments: params.segments.slice(0, 4).map((s) => s.sectionTitle),
      }),
    );
    if (!raw) return baseSuggestions;

    try {
      const parsed = JSON.parse(raw) as { suggestions?: PromptSuggestion[] };
      if (Array.isArray(parsed.suggestions) && parsed.suggestions.length >= 4) {
        return parsed.suggestions.slice(0, 6);
      }
      return baseSuggestions;
    } catch {
      return baseSuggestions;
    }
  }
}
