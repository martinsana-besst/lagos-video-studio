'use client';
/**
 * Painel de comparação lado a lado entre duas versões de roteiro de uma produção.
 * Destaca alterações na narração e diferença de duração cena a cena.
 */

import { useState } from 'react';
import { GitCompare } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { useLanguage } from './LanguageProvider';

interface SceneDiff {
  sceneNumber: number;
  status: 'UNCHANGED' | 'MODIFIED' | 'ADDED' | 'REMOVED';
  titleBefore: string | null;
  titleAfter: string | null;
  narrationChanged: boolean;
  narrationBefore: string | null;
  narrationAfter: string | null;
  onScreenTitleChanged: boolean;
  onScreenTitleBefore: string | null;
  onScreenTitleAfter: string | null;
  durationDeltaSec: number;
}

interface CompareResult {
  fromVersionNumber: number;
  toVersionNumber: number;
  totalDurationDeltaSec: number;
  changedScenesCount: number;
  scenes: SceneDiff[];
}

const DIFF_LABELS: Record<SceneDiff['status'], { pt: string; en: string }> = {
  UNCHANGED: { pt: 'Sem alteração', en: 'Unchanged' },
  MODIFIED: { pt: 'Alterada', en: 'Modified' },
  ADDED: { pt: 'Adicionada', en: 'Added' },
  REMOVED: { pt: 'Removida', en: 'Removed' },
};

/**
 * Permite selecionar versão base e versão nova e consultar as diferenças na API.
 */
export function VersionComparePanel({
  projectId,
  productionId,
  versions,
}: {
  projectId: string;
  productionId: string;
  versions: Array<{ id: string; versionNumber: number; changeSummary: string }>;
}) {
  const { lang, t } = useLanguage();
  // Ordena versões em ordem crescente para pré-selecionar a primeira e a mais recente
  const sorted = [...versions].sort((a, b) => a.versionNumber - b.versionNumber);
  const [fromVer, setFromVer] = useState<number>(sorted[0]?.versionNumber ?? 1);
  const [toVer, setToVer] = useState<number>(
    sorted[sorted.length - 1]?.versionNumber ?? 1,
  );
  const [diff, setDiff] = useState<CompareResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Só exibe o comparador quando existem pelo menos duas versões de roteiro
  if (sorted.length < 2) return null;

  /** Consulta o diff estrutural entre as versões selecionadas na API. */
  async function handleCompare() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ comparison: CompareResult }>(
        `/api/projects/${projectId}/productions/${productionId}/scripts/compare?from=${fromVer}&to=${toVer}`,
      );
      setDiff(res.comparison);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : lang === 'en'
            ? 'Error comparing versions'
            : 'Erro ao comparar versões',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display font-bold text-lagos-navy dark:text-lagos-cyan text-sm flex items-center gap-2">
            <GitCompare className="w-4 h-4 text-lagos-cyan" />
            {t.compareTitle}
          </h3>
          <p className="text-xs text-slate-500 dark:text-[#94A3B8]">{t.compareSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={fromVer}
            onChange={(e) => setFromVer(Number(e.target.value))}
            className="rounded-lg border border-slate-200 dark:border-[#2D3748] px-2.5 py-1.5 text-xs bg-white dark:bg-[#090D16]"
          >
            {sorted.map((v) => (
              <option key={v.id} value={v.versionNumber}>
                v{v.versionNumber} ({lang === 'en' ? 'Base' : 'Base'})
              </option>
            ))}
          </select>
          <span className="text-xs text-slate-400">→</span>
          <select
            value={toVer}
            onChange={(e) => setToVer(Number(e.target.value))}
            className="rounded-lg border border-slate-200 dark:border-[#2D3748] px-2.5 py-1.5 text-xs bg-white dark:bg-[#090D16]"
          >
            {sorted.map((v) => (
              <option key={v.id} value={v.versionNumber}>
                v{v.versionNumber} ({lang === 'en' ? 'New' : 'Nova'})
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={busy}
            onClick={handleCompare}
            className="rounded-lg bg-lagos-navy hover:bg-lagos-deep text-white px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
          >
            {busy ? t.comparingBtn : t.compareBtn}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      {diff && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-xs bg-slate-50 dark:bg-[#1E293B] border border-slate-200 dark:border-[#2D3748] rounded-xl px-3 py-2">
            <span className="text-slate-700 dark:text-[#F8FAFC]">
              <strong>v{diff.fromVersionNumber}</strong> → <strong>v{diff.toVersionNumber}</strong> ·{' '}
              {diff.changedScenesCount}{' '}
              {lang === 'en' ? 'scene(s) modified' : 'cena(s) modificada(s)'}
            </span>
            <span className="font-mono text-slate-600 dark:text-[#94A3B8]">
              {lang === 'en' ? 'Duration delta' : 'Diferença de duração'}:{' '}
              {diff.totalDurationDeltaSec >= 0 ? '+' : ''}
              {diff.totalDurationDeltaSec}s
            </span>
          </div>

          <div className="space-y-2 max-h-64 overflow-y-auto">
            {diff.scenes.map((scene) => (
              <div
                key={scene.sceneNumber}
                className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                  scene.status === 'UNCHANGED'
                    ? 'border-slate-200 dark:border-[#2D3748] bg-slate-50 dark:bg-[#1E293B] text-slate-500 dark:text-[#94A3B8]'
                    : 'border-amber-200 dark:border-amber-700/50 bg-amber-50/40 dark:bg-amber-950/30 text-slate-800 dark:text-[#F8FAFC]'
                }`}
              >
                <div className="flex items-center justify-between font-semibold">
                  <span>
                    {lang === 'en' ? 'Scene' : 'Cena'} {scene.sceneNumber}:{' '}
                    {scene.titleAfter ?? scene.titleBefore}
                  </span>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#2D3748]">
                    {DIFF_LABELS[scene.status]?.[lang] ?? scene.status}
                  </span>
                </div>
                {scene.narrationChanged && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                    <div className="bg-rose-50 dark:bg-rose-950/40 rounded p-2 border border-rose-200 dark:border-rose-800/60">
                      <span className="text-[10px] font-bold text-rose-700 dark:text-rose-300 block">
                        {t.before}:
                      </span>
                      {scene.narrationBefore ?? '—'}
                    </div>
                    <div className="bg-emerald-50 dark:bg-emerald-950/40 rounded p-2 border border-emerald-200 dark:border-emerald-800/60">
                      <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 block">
                        {t.after}:
                      </span>
                      {scene.narrationAfter ?? '—'}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
