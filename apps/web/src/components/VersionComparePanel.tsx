'use client';

import { useState } from 'react';
import { GitCompare } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';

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

export function VersionComparePanel({
  projectId,
  productionId,
  versions,
}: {
  projectId: string;
  productionId: string;
  versions: Array<{ id: string; versionNumber: number; changeSummary: string }>;
}) {
  const sorted = [...versions].sort((a, b) => a.versionNumber - b.versionNumber);
  const [fromVer, setFromVer] = useState<number>(sorted[0]?.versionNumber ?? 1);
  const [toVer, setToVer] = useState<number>(
    sorted[sorted.length - 1]?.versionNumber ?? 1,
  );
  const [diff, setDiff] = useState<CompareResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (sorted.length < 2) return null;

  async function handleCompare() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ comparison: CompareResult }>(
        `/api/projects/${projectId}/productions/${productionId}/scripts/compare?from=${fromVer}&to=${toVer}`,
      );
      setDiff(res.comparison);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao comparar versões');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display font-bold text-lagos-navy text-sm flex items-center gap-2">
            <GitCompare className="w-4 h-4 text-lagos-cyan" />
            Comparar Versões do Roteiro / Vídeo (RF-V06)
          </h3>
          <p className="text-xs text-slate-500">
            Visualize alterações cena a cena entre versões editadas por prompt.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={fromVer}
            onChange={(e) => setFromVer(Number(e.target.value))}
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
          >
            {sorted.map((v) => (
              <option key={v.id} value={v.versionNumber}>
                v{v.versionNumber} (Base)
              </option>
            ))}
          </select>
          <span className="text-xs text-slate-400">→</span>
          <select
            value={toVer}
            onChange={(e) => setToVer(Number(e.target.value))}
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
          >
            {sorted.map((v) => (
              <option key={v.id} value={v.versionNumber}>
                v{v.versionNumber} (Nova)
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={busy}
            onClick={handleCompare}
            className="rounded-lg bg-lagos-navy text-white px-3 py-1.5 text-xs font-semibold hover:bg-lagos-navyDark disabled:opacity-50"
          >
            {busy ? 'Comparando...' : 'Comparar'}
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
          <div className="flex items-center justify-between text-xs bg-slate-50 rounded-xl px-3 py-2">
            <span>
              <strong>v{diff.fromVersionNumber}</strong> → <strong>v{diff.toVersionNumber}</strong> ·{' '}
              {diff.changedScenesCount} cena(s) modificada(s)
            </span>
            <span className="font-mono text-slate-600">
              Delta duração: {diff.totalDurationDeltaSec >= 0 ? '+' : ''}
              {diff.totalDurationDeltaSec}s
            </span>
          </div>

          <div className="space-y-2 max-h-64 overflow-y-auto">
            {diff.scenes.map((scene) => (
              <div
                key={scene.sceneNumber}
                className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                  scene.status === 'UNCHANGED'
                    ? 'border-slate-100 bg-slate-50/50 text-slate-500'
                    : 'border-amber-200 bg-amber-50/40 text-slate-800'
                }`}
              >
                <div className="flex items-center justify-between font-semibold">
                  <span>
                    Cena {scene.sceneNumber}: {scene.titleAfter ?? scene.titleBefore}
                  </span>
                  <span className="uppercase text-[10px] px-2 py-0.5 rounded bg-white border border-slate-200">
                    {scene.status}
                  </span>
                </div>
                {scene.narrationChanged && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                    <div className="bg-rose-50/70 rounded p-2 border border-rose-100">
                      <span className="text-[10px] font-bold text-rose-700 block">Antes:</span>
                      {scene.narrationBefore ?? '—'}
                    </div>
                    <div className="bg-emerald-50/70 rounded p-2 border border-emerald-100">
                      <span className="text-[10px] font-bold text-emerald-700 block">Depois:</span>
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
