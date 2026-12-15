'use client';
/**
 * Passo 1 do fluxo de produção: Ingestão, validação e consolidação de fontes de dados.
 * Suporta upload de PDFs, planilhas (.xlsx/.csv), Google Sheets, conectores de API,
 * consolidação trimestral, compilação semanal de 7 dias e confirmação de período incompleto.
 */

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Link2,
  Lock,
  Sparkles,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { DAYS_OF_WEEK, type Periodicity } from '@lagos/shared';
import { apiFetch, ApiError, withAuthQuery } from '@/lib/api';
import { useLanguage } from '@/components/LanguageProvider';
import { formatStatus } from '@/lib/i18n';

interface Step1Props {
  projectId: string;
  productionId: string;
  periodicity: Periodicity;
  canEdit: boolean;
  documents: Array<{
    id: string;
    filename: string;
    storageKey?: string;
    pageCount: number;
    fileSizeBytes: number;
    dayOfWeek: number | null;
    segmentsJson: Array<{
      id: string;
      sectionTitle: string;
      summary: string;
      pageRange: string;
    }>;
  }>;
  spreadsheetImports: Array<{
    id: string;
    sourceType: string;
    filenameOrUrl: string;
    dayOfWeek: number | null;
    validationStatus: string;
    warningsAcknowledged: boolean;
    issuesJson: Array<{
      severity: 'ERROR' | 'WARNING';
      code: string;
      sheetName: string;
      rowNumber?: number;
      columnName?: string;
      message: string;
    }>;
  }>;
  quarterlySources: Array<{
    id: string;
    monthSlot: number;
    monthLabel: string;
    sourceProductionId: string;
  }>;
  monthlyCandidates: Array<{
    id: string;
    title: string;
    referencePeriod: string;
    status: string;
  }>;
  indicators: Array<{
    id: string;
    indicatorKey: string;
    label: string;
    valueText: string;
    numericValue: number | null;
    deltaText: string | null;
    category: string;
    sourceKind: string;
    sourceSheetName: string | null;
    sourceRowNumber: number | null;
    sourcePage: number;
    wasFormulaCalculated: boolean;
    isLocked: boolean;
  }>;
  latestValidation: {
    overallPassed: boolean;
    checksJson: Array<{
      ruleCode: string;
      label: string;
      status: 'PASSED' | 'WARNING' | 'FAILED';
      detail: string;
    }>;
  } | null;
  analytics: {
    completenessJson: {
      isComplete: boolean;
      expectedCount: number;
      presentCount: number;
      presentLabels: string[];
      missingLabels: string[];
      missingDays: number[];
      missingMonthSlots: number[];
    };
    comparisonsJson: Array<{
      indicatorKey: string;
      label: string;
      currentValue: string;
      previousValue: string;
      deltaPct: string;
    }>;
    trendsJson: Array<{
      metric: string;
      direction: string;
      insight: string;
    }>;
  } | null;
  hasScript: boolean;
  onRefresh: () => Promise<void>;
  onGoToScripts: () => void;
}

/**
 * Componente responsável pela etapa de entrada e auditoria dos dados antes da geração do roteiro.
 */
export function Step1DataUpload({
  projectId,
  productionId,
  periodicity,
  canEdit,
  documents,
  spreadsheetImports,
  quarterlySources,
  monthlyCandidates,
  indicators,
  latestValidation,
  analytics,
  hasScript,
  onRefresh,
  onGoToScripts,
}: Step1Props) {
  const { lang } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sheetConnections, setSheetConnections] = useState<
    Array<{ id: string; label: string; spreadsheetId: string }>
  >([]);
  const [selectedConnId, setSelectedConnId] = useState('');
  const [apiConnectors, setApiConnectors] = useState<
    Array<{ id: string; name: string; connectorType: string }>
  >([]);
  const [selectedApiConnId, setSelectedApiConnId] = useState('');
  const [selectedDay, setSelectedDay] = useState<number>(1);
  const [qSlots, setQSlots] = useState<Record<number, string>>({
    1: quarterlySources.find((s) => s.monthSlot === 1)?.sourceProductionId ?? '',
    2: quarterlySources.find((s) => s.monthSlot === 2)?.sourceProductionId ?? '',
    3: quarterlySources.find((s) => s.monthSlot === 3)?.sourceProductionId ?? '',
  });
  const [incompletePrompt, setIncompletePrompt] = useState<{
    message: string;
    missingLabels: string[];
  } | null>(null);
  const [justification, setJustification] = useState('');

  // Busca conexões autorizadas de Google Sheets e conectores de API configurados para o cliente
  useEffect(() => {
    void apiFetch<{
      connections: Array<{ id: string; label: string; spreadsheetId: string }>;
    }>(`/api/projects/${projectId}/sheet-connections`)
      .then((res) => {
        setSheetConnections(res.connections);
        if (res.connections[0]) setSelectedConnId(res.connections[0].id);
      })
      .catch(() => {});
    void apiFetch<{
      connectors: Array<{ id: string; name: string; connectorType: string }>;
    }>(`/api/projects/${projectId}/connectors`)
      .then((res) => {
        setApiConnectors(res.connectors);
        if (res.connectors[0]) setSelectedApiConnId(res.connectors[0].id);
      })
      .catch(() => {});
  }, [projectId]);

  /** Sincroniza dados a partir de um conector de API externo diretamente nesta produção. */
  async function handleSyncApiConnector() {
    if (!selectedApiConnId) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(
        `/api/projects/${projectId}/connectors/${selectedApiConnId}/sync`,
        {
          method: 'POST',
          body: JSON.stringify({ productionId }),
        },
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao sincronizar conector');
    } finally {
      setBusy(false);
    }
  }

  /** Envia um PDF para extração e segmentação automática (associado ao dia na periodicidade semanal). */
  async function handlePdfUpload(file: File, dayOfWeek?: number) {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const q = dayOfWeek ? `?dayOfWeek=${dayOfWeek}` : '';
      await apiFetch(`/api/projects/${projectId}/productions/${productionId}/pdf${q}`, {
        method: 'POST',
        body: form,
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao processar PDF');
    } finally {
      setBusy(false);
    }
  }

  /** Envia uma planilha .xlsx ou .csv para validação estrutural e importação de indicadores. */
  async function handleSpreadsheetUpload(file: File, dayOfWeek?: number) {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const q = dayOfWeek ? `?dayOfWeek=${dayOfWeek}` : '';
      await apiFetch(
        `/api/projects/${projectId}/productions/${productionId}/spreadsheets${q}`,
        {
          method: 'POST',
          body: form,
        },
      );
      await onRefresh();
    } catch (err) {
      await onRefresh();
      setError(
        err instanceof ApiError
          ? err.message
          : 'Planilha com erro de validação — verifique as colunas e células.',
      );
    } finally {
      setBusy(false);
    }
  }

  /** Importa indicadores de uma planilha Google Sheets previamente autorizada no projeto. */
  async function handleImportGoogleSheet() {
    if (!selectedConnId) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(
        `/api/projects/${projectId}/productions/${productionId}/import-google-sheet`,
        {
          method: 'POST',
          body: JSON.stringify({
            connectionId: selectedConnId,
            dayOfWeek: periodicity === 'WEEKLY' ? selectedDay : undefined,
          }),
        },
      );
      await onRefresh();
    } catch (err) {
      await onRefresh();
      setError(err instanceof ApiError ? err.message : 'Erro ao importar Google Sheet');
    } finally {
      setBusy(false);
    }
  }

  /** Registra ciência dos avisos não bloqueantes da planilha para liberar a geração do roteiro. */
  async function handleAckWarnings() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(
        `/api/projects/${projectId}/productions/${productionId}/acknowledge-warnings`,
        { method: 'POST' },
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao confirmar avisos');
    } finally {
      setBusy(false);
    }
  }

  /** Carrega arquivos PDF de demonstração (único ou pacote semanal de 7 dias). */
  async function handleLoadSample() {
    setBusy(true);
    setError(null);
    try {
      if (periodicity === 'WEEKLY') {
        await apiFetch(
          `/api/projects/${projectId}/productions/${productionId}/load-sample-weekly-pdfs`,
          { method: 'POST', body: JSON.stringify({ days: [1, 2, 3, 4, 5, 6, 7] }) },
        );
      } else {
        await apiFetch(
          `/api/projects/${projectId}/productions/${productionId}/load-sample-pdf`,
          { method: 'POST' },
        );
      }
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar arquivos exemplo');
    } finally {
      setBusy(false);
    }
  }

  /** Consolida até 3 produções mensais selecionadas para compor uma produção trimestral. */
  async function handleLinkQuarterly() {
    setBusy(true);
    setError(null);
    try {
      const sources = [1, 2, 3]
        .filter((slot) => Boolean(qSlots[slot]))
        .map((slot) => {
          const found = monthlyCandidates.find((m) => m.id === qSlots[slot]);
          return {
            monthSlot: slot,
            sourceProductionId: qSlots[slot],
            monthLabel: found?.referencePeriod || `Mês ${slot}`,
          };
        });
      await apiFetch(
        `/api/projects/${projectId}/productions/${productionId}/quarterly-sources`,
        {
          method: 'POST',
          body: JSON.stringify({ sources }),
        },
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao consolidar trimestre');
    } finally {
      setBusy(false);
    }
  }

  /** Dispara a geração do roteiro em cenas pela IA, tratando decisão de período incompleto. */
  async function handleGenerateScript(confirmIncomplete = false) {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(
        `/api/projects/${projectId}/productions/${productionId}/generate-script`,
        {
          method: 'POST',
          body: JSON.stringify(
            confirmIncomplete
              ? { confirmIncomplete: true, justification: justification.trim() }
              : {},
          ),
        },
      );
      setIncompletePrompt(null);
      await onRefresh();
      onGoToScripts();
    } catch (err) {
      // Quando o período está incompleto e a política exige confirmação, abre o prompt de justificativa
      if (err instanceof ApiError && err.code === 'INCOMPLETE_PERIOD_DECISION_REQUIRED') {
        setIncompletePrompt({
          message: err.message,
          missingLabels: analytics?.completenessJson.missingLabels ?? [],
        });
      } else {
        setError(err instanceof ApiError ? err.message : 'Erro ao gerar roteiro');
      }
    } finally {
      setBusy(false);
    }
  }

  const pos = indicators.find((i) => i.indicatorKey === 'sentiment_positive')?.numericValue ?? 24;
  const neu = indicators.find((i) => i.indicatorKey === 'sentiment_neutral')?.numericValue ?? 64;
  const neg = indicators.find((i) => i.indicatorKey === 'sentiment_negative')?.numericValue ?? 12;

  // Separa erros bloqueantes de avisos ainda pendentes de ciência nas planilhas importadas
  const sheetErrors = spreadsheetImports.flatMap((s) =>
    s.issuesJson.filter((i) => i.severity === 'ERROR'),
  );
  const unackedSheetWarnings = spreadsheetImports
    .filter((s) => !s.warningsAcknowledged)
    .flatMap((s) => s.issuesJson.filter((i) => i.severity === 'WARNING'));

  return (
    <div className="space-y-6">
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-xl text-sm">
          {error}
        </div>
      )}

      {/* Alertas estruturais de planilha */}
      {sheetErrors.length > 0 && (
        <div className="bg-red-50 border border-red-300 rounded-2xl p-5 space-y-2">
          <div className="font-bold text-red-900 text-sm flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" />
            Erros bloqueantes detectados na planilha (vídeo bloqueado até correção):
          </div>
          <ul className="list-disc pl-5 text-xs text-red-800 space-y-1">
            {sheetErrors.map((issue, idx) => (
              <li key={idx}>
                <strong>[{issue.code}]</strong> {issue.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {unackedSheetWarnings.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="font-bold text-amber-900 text-sm flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" />
              {lang === 'en' ? 'Spreadsheet import notices:' : 'Avisos de importação da planilha:'}
            </div>
            <ul className="list-disc pl-5 text-xs text-amber-800 space-y-0.5">
              {unackedSheetWarnings.map((w, idx) => (
                <li key={idx}>{w.message}</li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            disabled={!canEdit || busy}
            onClick={handleAckWarnings}
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold"
          >
            Confirmar ciência dos avisos
          </button>
        </div>
      )}

      {/* Decisão para Semana/Trimestre Incompleto */}
      {incompletePrompt && (
        <div className="bg-amber-50 border-2 border-amber-400 rounded-2xl p-5 space-y-3">
          <div className="font-display font-bold text-amber-950 text-base flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-600" />
            Período Incompleto — Deseja seguir ou bloquear?
          </div>
          <p className="text-sm text-amber-900">{incompletePrompt.message}</p>
          <input
            value={justification}
            onChange={(e) => setJustification(e.target.value)}
            placeholder="Justificativa obrigatória para seguir com período incompleto (ex.: Feriado sem boletim)..."
            className="w-full rounded-xl border border-amber-300 bg-white px-3.5 py-2 text-sm"
          />
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => setIncompletePrompt(null)}
              className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-semibold"
            >
              Bloquear e completar os dados
            </button>
            <button
              type="button"
              disabled={busy || justification.trim().length < 4}
              onClick={() => handleGenerateScript(true)}
              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold disabled:opacity-45"
            >
              Seguir mesmo assim com aviso →
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-5">
          {periodicity === 'QUARTERLY' ? (
            <>
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Consolidação Trimestral (A partir das Produções Mensais)
                </h2>
                <p className="text-sm text-slate-500">
                  Selecione até 3 relatórios mensais do mesmo projeto para consolidar o trimestre.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {[1, 2, 3].map((slot) => (
                  <div key={slot} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50">
                    <label className="block text-xs font-bold text-lagos-navy mb-1.5">
                      Mês {slot} do Trimestre
                    </label>
                    <select
                      value={qSlots[slot] ?? ''}
                      onChange={(e) => setQSlots({ ...qSlots, [slot]: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                    >
                      <option value="">-- Selecione um mensal --</option>
                      {monthlyCandidates.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.referencePeriod} · {m.title}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
              <button
                type="button"
                disabled={!canEdit || busy}
                onClick={handleLinkQuarterly}
                className="px-4 py-2.5 rounded-xl bg-lagos-navy text-white text-sm font-semibold"
              >
                Consolidar Meses do Trimestre
              </button>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900 dark:text-[#F8FAFC]">
                    {periodicity === 'WEEKLY'
                      ? (lang === 'en' ? 'Weekly Compilation (7 days: Monday to Sunday)' : 'Compilação Semanal (7 dias: Segunda a Domingo)')
                      : (lang === 'en' ? 'Data Sources (PDF, Spreadsheet, or Combined)' : 'Fontes de Dados (PDF, Planilha ou Combinado)')}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#94A3B8]">
                    {periodicity === 'WEEKLY'
                      ? (lang === 'en' ? 'Accepts 7 daily PDFs and/or daily spreadsheets.' : 'Envie 7 PDFs diários e/ou planilhas diárias.')
                      : (lang === 'en' ? 'Upload a spreadsheet, a PDF, or combine both.' : 'Envie uma planilha, um PDF ou combine ambos.')}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={withAuthQuery(`/api/projects/${projectId}/spreadsheet-template?format=xlsx`)}
                    className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-200 text-lagos-navy hover:bg-slate-50 inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" /> Modelo .xlsx
                  </a>
                  <a
                    href={withAuthQuery(`/api/projects/${projectId}/spreadsheet-template?format=csv`)}
                    className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-200 text-lagos-navy hover:bg-slate-50 inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" /> Modelo .csv
                  </a>
                  <button
                    type="button"
                    disabled={!canEdit || busy}
                    onClick={handleLoadSample}
                    className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-indigo-50 text-lagos-navy hover:bg-indigo-100"
                  >
                    {periodicity === 'WEEKLY' ? 'Carregar 7 PDFs Exemplo' : 'Carregar PDF Exemplo'}
                  </button>
                </div>
              </div>

              {periodicity === 'WEEKLY' && (
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
                  {DAYS_OF_WEEK.map((d) => {
                    const hasPdf = documents.some((doc) => doc.dayOfWeek === d.day);
                    const hasSheet = spreadsheetImports.some(
                      (s) => s.dayOfWeek === d.day && s.validationStatus !== 'INVALID_BLOCKED',
                    );
                    const active = selectedDay === d.day;
                    return (
                      <button
                        key={d.day}
                        type="button"
                        onClick={() => setSelectedDay(d.day)}
                        className={`p-2.5 rounded-xl border text-left text-xs transition-all ${
                          active
                            ? 'border-lagos-navy bg-indigo-50 ring-2 ring-lagos-navy/20'
                            : hasPdf || hasSheet
                              ? 'border-emerald-200 bg-emerald-50/50'
                              : 'border-slate-200 bg-slate-50'
                        }`}
                      >
                        <div className="font-bold text-slate-900 flex items-center gap-1">
                          <CalendarDays className="w-3 h-3 text-lagos-navy" />
                          {d.short}
                        </div>
                        <div className="text-[11px] text-slate-600 mt-1">
                          {hasPdf && hasSheet
                            ? 'PDF + Planilha'
                            : hasPdf
                              ? 'PDF ok'
                              : hasSheet
                                ? 'Planilha ok'
                                : 'Pendente'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Upload PDF + Planilha (.xlsx/.csv) + Google Sheets */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="border-2 border-dashed border-slate-200 rounded-xl p-4 bg-slate-50/60 space-y-2.5">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <FileText className="w-4 h-4 text-lagos-navy" />
                    Enviar PDF {periodicity === 'WEEKLY' ? `(${DAYS_OF_WEEK[selectedDay - 1]?.short})` : '(Textos e Destaques)'}
                  </div>
                  <label
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold border ${
                      canEdit && !busy
                        ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50 cursor-pointer'
                        : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    <Upload className="w-3.5 h-3.5" /> Selecionar PDF
                    <input
                      type="file"
                      accept="application/pdf,.pdf"
                      disabled={!canEdit || busy}
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handlePdfUpload(f, periodicity === 'WEEKLY' ? selectedDay : undefined);
                      }}
                    />
                  </label>
                </div>

                <div className="border-2 border-dashed border-emerald-200 rounded-xl p-4 bg-emerald-50/30 space-y-2.5">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                    Enviar Planilha .xlsx / .csv {periodicity === 'WEEKLY' ? `(${DAYS_OF_WEEK[selectedDay - 1]?.short})` : '(Números)'}
                  </div>
                  <label
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold border ${
                      canEdit && !busy
                        ? 'bg-white border-emerald-300 text-emerald-900 hover:bg-emerald-50 cursor-pointer'
                        : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    <Upload className="w-3.5 h-3.5" /> Selecionar .xlsx ou .csv
                    <input
                      type="file"
                      accept=".xlsx,.csv"
                      disabled={!canEdit || busy}
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleSpreadsheetUpload(f, periodicity === 'WEEKLY' ? selectedDay : undefined);
                      }}
                    />
                  </label>
                </div>
              </div>

              {sheetConnections.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <Link2 className="w-4 h-4 text-lagos-navy" />
                  <select
                    value={selectedConnId}
                    onChange={(e) => setSelectedConnId(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  >
                    {sheetConnections.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!canEdit || busy || !selectedConnId}
                    onClick={handleImportGoogleSheet}
                    className="px-3.5 py-1.5 rounded-lg bg-lagos-navy text-white text-xs font-semibold"
                  >
                    Importar Google Sheets
                  </button>
                </div>
              )}

              {apiConnectors.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 p-3.5 rounded-xl bg-indigo-50/50 border border-indigo-200">
                  <span className="text-xs font-bold text-lagos-navy">Conector API:</span>
                  <select
                    value={selectedApiConnId}
                    onChange={(e) => setSelectedApiConnId(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  >
                    {apiConnectors.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.connectorType})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!canEdit || busy || !selectedApiConnId}
                    onClick={handleSyncApiConnector}
                    className="px-3.5 py-1.5 rounded-lg bg-lagos-navy text-white text-xs font-semibold"
                  >
                    Importar nesta Produção
                  </button>
                </div>
              )}

              {(documents.length > 0 || spreadsheetImports.length > 0) && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="text-xs font-bold text-slate-600">
                    Arquivos e Segmentação Automática ({documents.length} PDFs · {spreadsheetImports.length} Planilhas)
                  </div>
                  {documents.map((doc) => (
                    <div key={doc.id} className="rounded-xl border border-slate-200 p-3 bg-slate-50 text-xs space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          {doc.filename} ({doc.pageCount} págs.{doc.dayOfWeek ? ` · Dia ${doc.dayOfWeek}` : ''})
                        </span>
                        {doc.storageKey && (
                          <a
                            href={withAuthQuery(`/api/projects/${projectId}/storage/object?key=${encodeURIComponent(doc.storageKey)}`)}
                            target="_blank"
                            rel="noreferrer"
                            className="font-semibold text-lagos-navy hover:underline"
                          >
                            Abrir PDF →
                          </a>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {doc.segmentsJson.map((seg) => (
                          <span key={seg.id} className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] text-slate-600">
                            {seg.sectionTitle} ({seg.pageRange})
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                  {spreadsheetImports.map((imp) => (
                    <div key={imp.id} className="rounded-xl border border-emerald-200 p-2.5 bg-emerald-50/40 text-xs flex items-center justify-between">
                      <span className="font-medium text-slate-800">
                        [{imp.sourceType}] {imp.filenameOrUrl}
                        {imp.dayOfWeek ? ` · Dia ${imp.dayOfWeek}` : ''}
                      </span>
                      <span className="font-semibold text-emerald-800 dark:text-emerald-300">{formatStatus(imp.validationStatus, lang)}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {/* Checklist Integridade */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 mb-1">
              {lang === 'en' ? 'Integrity Checklist' : 'Checklist de Integridade'}
            </h2>
            <p className="text-xs text-slate-500 mb-4">
              Validação automática das fontes e completude do período.
            </p>

            {!latestValidation ? (
              <div className="text-sm text-slate-500 bg-slate-50 rounded-xl p-4 border border-slate-200">
                Envie um PDF ou planilha validada para executar as regras do projeto.
              </div>
            ) : (
              <div className="space-y-2.5">
                {latestValidation.checksJson.map((check) => (
                  <div
                    key={check.ruleCode}
                    className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-100"
                  >
                    {check.status === 'PASSED' ? (
                      <CheckCircle2 className="w-5 h-5 text-lagos-navy shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle
                        className={`w-5 h-5 shrink-0 mt-0.5 ${
                          check.status === 'FAILED' ? 'text-red-600' : 'text-amber-600'
                        }`}
                      />
                    )}
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{check.label}</div>
                      <div className="text-xs text-slate-500">{check.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-5 mt-5 border-t border-slate-100">
            {hasScript ? (
              <button
                type="button"
                onClick={onGoToScripts}
                className="w-full py-2.5 px-4 rounded-xl bg-lagos-navy text-white text-sm font-semibold hover:bg-lagos-deep transition-colors"
              >
                Abrir Roteiro Gerado →
              </button>
            ) : (
              <button
                type="button"
                disabled={
                  !canEdit ||
                  busy ||
                  !latestValidation?.overallPassed ||
                  sheetErrors.length > 0 ||
                  unackedSheetWarnings.length > 0
                }
                onClick={() => handleGenerateScript(false)}
                className="w-full py-2.5 px-4 rounded-xl bg-lagos-navy text-white text-sm font-semibold hover:bg-lagos-deep disabled:opacity-45 flex items-center justify-center gap-2 transition-colors"
              >
                <Sparkles className="w-4 h-4" />
                {busy ? 'Processando...' : 'Gerar Roteiro em Cenas com IA →'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Comparação e Tendências */}
      {analytics && (analytics.comparisonsJson.length > 0 || analytics.trendsJson.length > 0) && (
        <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2 font-display font-bold text-lagos-navy dark:text-[#F8FAFC]">
            <TrendingUp className="w-5 h-5 text-lagos-cyan" />
            {lang === 'en' ? 'Period Comparison & Trends' : 'Comparação com Períodos Anteriores e Tendências'}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {analytics.comparisonsJson.map((c) => (
              <div key={c.indicatorKey} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-sm">
                <div>
                  <div className="font-semibold text-slate-900">{c.label}</div>
                  <div className="text-xs text-slate-500">
                    Anterior: {c.previousValue} → Atual: {c.currentValue}
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-indigo-100 text-lagos-navy text-xs font-bold">
                  {c.deltaPct}
                </span>
              </div>
            ))}
            {analytics.trendsJson.map((t, idx) => (
              <div key={idx} className="p-3.5 rounded-xl bg-indigo-50/50 border border-indigo-100 text-sm">
                <div className="flex items-center justify-between mb-1">
                  <span className="font-semibold text-lagos-navy">{t.metric}</span>
                  <span className="text-xs font-bold text-emerald-700">{t.direction}</span>
                </div>
                <div className="text-xs text-slate-600">{t.insight}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Dados Estruturados + Sentimento */}
      {indicators.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display font-bold text-slate-900">
                Dados Estruturados (Travados na Fonte)
              </h3>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 flex items-center gap-1">
                <Lock className="w-3 h-3" /> {indicators.length} campos auditados
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase text-slate-400 border-b border-slate-100">
                    <th className="pb-2">Indicador</th>
                    <th className="pb-2">Valor</th>
                    <th className="pb-2">Variação</th>
                    <th className="pb-2">Origem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {indicators.map((ind) => (
                    <tr key={ind.id}>
                      <td className="py-2.5 font-medium text-slate-900">{ind.label}</td>
                      <td className="py-2.5 font-semibold text-lagos-navy">{ind.valueText}</td>
                      <td className="py-2.5 text-slate-600">{ind.deltaText || '—'}</td>
                      <td className="py-2.5 text-xs text-slate-500">
                        {ind.sourceKind === 'SPREADSHEET'
                          ? `Planilha · ${ind.sourceSheetName ?? 'Indicadores'} · L${ind.sourceRowNumber ?? ind.sourcePage}${ind.wasFormulaCalculated ? ' (fórmula calculada)' : ''}`
                          : ind.sourceKind === 'QUARTERLY_CONSOLIDATION'
                            ? 'Consolidação Trimestral'
                            : ind.sourceKind === 'API_CONNECTOR'
                              ? 'Conector de API'
                              : `PDF · pág. ${String(ind.sourcePage).padStart(2, '0')}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
            <h3 className="font-display font-bold text-slate-900 mb-3">
              Como a cobertura se distribui
            </h3>
            <div className="h-5 w-full rounded-full overflow-hidden flex mb-4">
              <div style={{ width: `${pos}%` }} className="bg-emerald-700" />
              <div style={{ width: `${neu}%` }} className="bg-slate-500" />
              <div style={{ width: `${neg}%` }} className="bg-red-700" />
            </div>
            <div className="space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-700" /> Positivo
                </span>
                <strong>{pos}%</strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-500" /> Neutro
                </span>
                <strong>{neu}%</strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-700" /> Negativo
                </span>
                <strong>{neg}%</strong>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
