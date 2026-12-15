'use client';
/**
 * Painel de custos estimados isolados por cliente ou por produção específica.
 * Consolida consumo de IA, narração natural, avatar realista e renderização de vídeo.
 */

import { useEffect, useState } from 'react';
import { Cpu, DollarSign, Film, Mic, UserSquare2 } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useLanguage } from './LanguageProvider';

interface CostSummary {
  projectId: string;
  productionId: string | null;
  grandTotalUsd: number;
  byProvider: Record<
    string,
    { totalCostUsd: number; totalUnits: number; entriesCount: number }
  >;
  entries: Array<{
    id: string;
    provider: string;
    operation: string;
    units: number;
    unitType: string;
    estimatedCostUsd: number;
    createdAt: string;
  }>;
}

/** Metadados visuais (rótulo traduzido, ícone e destaque) por provedor de custo. */
const PROVIDER_META: Record<
  string,
  { pt: string; en: string; icon: typeof Cpu; accent: string }
> = {
  AI_LLM: {
    pt: 'IA & Roteirização',
    en: 'AI & Scripting',
    icon: Cpu,
    accent: 'text-indigo-600 bg-indigo-50 dark:bg-sky-950 dark:text-sky-300',
  },
  ELEVENLABS: {
    pt: 'Narração Natural',
    en: 'Natural Voiceover',
    icon: Mic,
    accent: 'text-cyan-700 bg-cyan-50 dark:bg-cyan-950 dark:text-cyan-300',
  },
  HEYGEN: {
    pt: 'Apresentador Realista',
    en: 'Realistic Avatar',
    icon: UserSquare2,
    accent: 'text-amber-700 bg-amber-50 dark:bg-amber-950 dark:text-amber-300',
  },
  RENDERING: {
    pt: 'Renderização MP4',
    en: 'MP4 Rendering',
    icon: Film,
    accent: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-950 dark:text-emerald-300',
  },
};

/**
 * Exibe o resumo financeiro e os lançamentos recentes de custo do projeto/produção.
 */
export function CostDashboardCard({
  projectId,
  productionId,
}: {
  projectId: string;
  productionId?: string;
}) {
  const { lang, t } = useLanguage();
  const [summary, setSummary] = useState<CostSummary | null>(null);

  // Busca o consolidado de custos na API filtrando opcionalmente por produção
  useEffect(() => {
    const qs = productionId ? `?productionId=${encodeURIComponent(productionId)}` : '';
    apiFetch<CostSummary>(`/api/projects/${projectId}/costs${qs}`)
      .then(setSummary)
      .catch(() => null);
  }, [projectId, productionId]);

  if (!summary) return null;

  return (
    <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-6 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display font-bold text-lagos-navy dark:text-lagos-cyan flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-lagos-cyan" />
            {t.costsTitle}
          </h3>
          <p className="text-xs text-slate-500 dark:text-[#94A3B8]">{t.costsSubtitle}</p>
        </div>
        <div className="px-3 py-1.5 rounded-xl bg-lagos-navy text-white text-xs font-bold">
          {t.costsTotal}: USD ${summary.grandTotalUsd.toFixed(4)}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {Object.entries(PROVIDER_META).map(([key, meta]) => {
          const stat = summary.byProvider[key] ?? {
            totalCostUsd: 0,
            totalUnits: 0,
            entriesCount: 0,
          };
          const Icon = meta.icon;
          return (
            <div
              key={key}
              className="rounded-xl border border-slate-200 dark:border-[#2D3748] p-3 bg-slate-50 dark:bg-[#1E293B]"
            >
              <div className="flex items-center gap-2 mb-1">
                <span className={`p-1.5 rounded-lg ${meta.accent}`}>
                  <Icon className="w-3.5 h-3.5" />
                </span>
                <span className="text-[11px] font-bold text-slate-700 dark:text-[#F8FAFC]">
                  {meta[lang]}
                </span>
              </div>
              <p className="text-base font-bold text-lagos-navy dark:text-lagos-cyan">
                ${stat.totalCostUsd.toFixed(4)}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-[#94A3B8]">
                {stat.entriesCount} {lang === 'en' ? 'ops' : 'op.'} · {stat.totalUnits}{' '}
                {lang === 'en' ? 'units' : 'un.'}
              </p>
            </div>
          );
        })}
      </div>

      {summary.entries.length > 0 && (
        <div className="border-t border-slate-200 dark:border-[#2D3748] pt-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#94A3B8] mb-2">
            {t.costsRecent}
          </p>
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {summary.entries.slice(0, 6).map((entry) => {
              const provLabel = PROVIDER_META[entry.provider]?.[lang] ?? entry.provider;
              return (
                <div
                  key={entry.id}
                  className="flex items-center justify-between text-xs bg-slate-50 dark:bg-[#1E293B] border border-transparent dark:border-[#2D3748] px-3 py-1.5 rounded-lg"
                >
                  <span className="text-slate-700 dark:text-[#F8FAFC]">
                    <strong>{provLabel}</strong> · {entry.operation}
                  </span>
                  <span className="font-mono text-slate-600 dark:text-[#94A3B8]">
                    ${entry.estimatedCostUsd.toFixed(4)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
