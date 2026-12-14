'use client';

import { useEffect, useState } from 'react';
import { Cpu, DollarSign, Film, Mic, UserSquare2 } from 'lucide-react';
import { apiFetch } from '@/lib/api';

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

const PROVIDER_META: Record<
  string,
  { label: string; icon: typeof Cpu; accent: string }
> = {
  AI_LLM: { label: 'IA & Roteirização', icon: Cpu, accent: 'text-indigo-600 bg-indigo-50' },
  ELEVENLABS: { label: 'ElevenLabs TTS', icon: Mic, accent: 'text-cyan-700 bg-cyan-50' },
  HEYGEN: { label: 'HeyGen Avatar', icon: UserSquare2, accent: 'text-amber-700 bg-amber-50' },
  RENDERING: { label: 'Renderização', icon: Film, accent: 'text-emerald-700 bg-emerald-50' },
};

export function CostDashboardCard({
  projectId,
  productionId,
}: {
  projectId: string;
  productionId?: string;
}) {
  const [summary, setSummary] = useState<CostSummary | null>(null);

  useEffect(() => {
    const qs = productionId ? `?productionId=${encodeURIComponent(productionId)}` : '';
    apiFetch<CostSummary>(`/api/projects/${projectId}/costs${qs}`)
      .then(setSummary)
      .catch(() => null);
  }, [projectId, productionId]);

  if (!summary) return null;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display font-bold text-lagos-navy flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-lagos-cyan" />
            Painel de Custos (RF-O04 · RNF-07)
          </h3>
          <p className="text-xs text-slate-500">
            Consumo isolado deste projeto em IA, ElevenLabs, HeyGen e Renderização
          </p>
        </div>
        <div className="px-3 py-1.5 rounded-xl bg-lagos-navy text-white text-xs font-bold">
          Total estimado: USD ${summary.grandTotalUsd.toFixed(4)}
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
            <div key={key} className="rounded-xl border border-slate-100 p-3 bg-slate-50">
              <div className="flex items-center gap-2 mb-1">
                <span className={`p-1.5 rounded-lg ${meta.accent}`}>
                  <Icon className="w-3.5 h-3.5" />
                </span>
                <span className="text-[11px] font-bold text-slate-700">{meta.label}</span>
              </div>
              <p className="text-base font-bold text-lagos-navy">
                ${stat.totalCostUsd.toFixed(4)}
              </p>
              <p className="text-[11px] text-slate-500">
                {stat.entriesCount} op. · {stat.totalUnits} un.
              </p>
            </div>
          );
        })}
      </div>

      {summary.entries.length > 0 && (
        <div className="border-t border-slate-100 pt-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-2">
            Últimos lançamentos
          </p>
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {summary.entries.slice(0, 6).map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between text-xs bg-slate-50 px-3 py-1.5 rounded-lg"
              >
                <span className="text-slate-700">
                  <strong>{entry.provider}</strong> · {entry.operation}
                </span>
                <span className="font-mono text-slate-600">
                  ${entry.estimatedCostUsd.toFixed(4)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
