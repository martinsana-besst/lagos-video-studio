'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Player } from '@remotion/player';
import { ArrowDown, ArrowUp, CheckCircle2, Layers, Lock, Pencil, Plus, Save, Send, Sparkles, Trash2 } from 'lucide-react';
import {
  SCENE_TYPES,
  type AvatarMode,
  type BrandKit,
  type Periodicity,
  type SceneType,
  type ScriptScene,
  type VisualStyle,
} from '@lagos/shared';
import { calculateTotalFrames, MonthlyReportVideo, VIDEO_FPS, VIDEO_HEIGHT, VIDEO_WIDTH } from '@lagos/video-engine';
import { apiFetch, ApiError } from '@/lib/api';
import { VersionComparePanel } from './VersionComparePanel';

interface ScriptVersionItem {
  id: string;
  versionNumber: number;
  origin: string;
  promptText: string | null;
  changeSummary: string;
  scenesJson: ScriptScene[];
  totalDurationSec: number;
  approvalStatus: string;
  createdAt: string;
}

interface Step2Props {
  projectId: string;
  productionId: string;
  projectName: string;
  clientName: string;
  productionTitle: string;
  referencePeriod: string;
  periodicity?: Periodicity;
  visualStyle: VisualStyle;
  avatarMode?: AvatarMode;
  heygenAvatarId?: string | null;
  editingMode?: 'PROMPT_ONLY' | 'MANUAL_RIC';
  ricModePaused?: boolean;
  brandKit: BrandKit;
  scripts: ScriptVersionItem[];
  canEdit: boolean;
  canApprove: boolean;
  onRefresh: () => Promise<void>;
  onGoToVoice: () => void;
}

export function Step2PromptScript({
  projectId,
  productionId,
  projectName,
  clientName,
  productionTitle,
  referencePeriod,
  periodicity = 'MONTHLY',
  visualStyle,
  avatarMode = 'NONE',
  heygenAvatarId = null,
  editingMode = 'PROMPT_ONLY',
  ricModePaused = true,
  brandKit,
  scripts,
  canEdit,
  canApprove,
  onRefresh,
  onGoToVoice,
}: Step2Props) {
  const router = useRouter();
  const activeScript = scripts[0] ?? null;
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('');
  const [targetScene, setTargetScene] = useState<string>('ALL');
  const [editingManually, setEditingManually] = useState(false);
  const [draftScenes, setDraftScenes] = useState<ScriptScene[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isManualRicActive = editingMode === 'MANUAL_RIC' && !ricModePaused;

  const displayedScript =
    scripts.find((s) => s.id === selectedVersionId) ?? activeScript;

  function openManualEditor() {
    if (!displayedScript) return;
    setDraftScenes(displayedScript.scenesJson.map((s) => ({ ...s })));
    setEditingManually(true);
    setError(null);
  }

  async function handleSaveManualEdit() {
    if (draftScenes.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/projects/${projectId}/productions/${productionId}/scripts/manual-edit`, {
        method: 'PUT',
        body: JSON.stringify({
          scenes: draftScenes.map((s, idx) => ({ ...s, sceneNumber: idx + 1 })),
        }),
      });
      setEditingManually(false);
      setSelectedVersionId(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar edição direta das cenas');
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateSeriesPackage() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ seriesGroupId: string }>(
        `/api/projects/${projectId}/productions/${productionId}/generate-series`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      router.push(`/projetos/${projectId}/series/${res.seriesGroupId}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao gerar pacote modular de 5 vídeos');
      setBusy(false);
    }
  }

  async function handlePromptSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!prompt.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/projects/${projectId}/productions/${productionId}/prompt-edit`, {
        method: 'POST',
        body: JSON.stringify({
          prompt: prompt.trim(),
          targetSceneNumber: targetScene === 'ALL' ? undefined : Number(targetScene),
        }),
      });
      setPrompt('');
      setSelectedVersionId(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao editar roteiro via prompt');
    } finally {
      setBusy(false);
    }
  }

  async function handleApproveScript() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/projects/${projectId}/productions/${productionId}/approve-script`, {
        method: 'POST',
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao aprovar roteiro');
    } finally {
      setBusy(false);
    }
  }

  if (!displayedScript) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-600">
        Valide o PDF na Etapa 1 e clique em &ldquo;Gerar Roteiro em Cenas com IA&rdquo; para continuar.
      </div>
    );
  }

  const totalFrames = calculateTotalFrames(displayedScript.scenesJson, VIDEO_FPS);

  return (
    <div className="space-y-6">
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-xl text-sm">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Lista de Cenas (Somente Leitura + Travas de Fonte) + Caixa de Prompt */}
        <div className="lg:col-span-7 space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display font-bold text-lg text-slate-900">
                  Roteiro em Cenas · v{displayedScript.versionNumber}
                </h2>
                <p className="text-xs text-slate-500">
                  Edite via prompt (RF-R05) ou diretamente por cena e duração (RF-R04 / RF-V02). Indicadores travados na fonte são preservados.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`text-[11px] font-semibold px-2.5 py-1 rounded-full ${
                    isManualRicActive
                      ? 'bg-indigo-100 text-lagos-navy border border-indigo-200'
                      : 'bg-slate-100 text-slate-600 border border-slate-200'
                  }`}
                >
                  {isManualRicActive
                    ? 'Modo RIC Manual Ativo (RF-N06)'
                    : 'Modo: Prompt · Versão RIC Pausada (RF-N06)'}
                </span>
                {canEdit && isManualRicActive && !editingManually && (
                  <button
                    type="button"
                    onClick={openManualEditor}
                    className="text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-lagos-navy inline-flex items-center gap-1"
                  >
                    <Pencil className="w-3.5 h-3.5" /> Editar Cenas (RIC)
                  </button>
                )}
                {canEdit && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleGenerateSeriesPackage}
                    className="text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-lagos-navy border border-indigo-200 inline-flex items-center gap-1"
                  >
                    <Layers className="w-3.5 h-3.5" /> Gerar Pacote 5 Vídeos (RF-04)
                  </button>
                )}
                <select
                  value={displayedScript.id}
                  onChange={(e) => setSelectedVersionId(e.target.value)}
                  className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-slate-50"
                >
                  {scripts.map((sv) => (
                    <option key={sv.id} value={sv.id}>
                      v{sv.versionNumber} ({sv.approvalStatus})
                    </option>
                  ))}
                </select>
                <span
                  className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                    displayedScript.approvalStatus === 'APPROVED'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}
                >
                  {displayedScript.approvalStatus === 'APPROVED' ? 'Roteiro Aprovado' : 'Aguardando Aprovação'}
                </span>
              </div>
            </div>

            {editingManually ? (
              <div className="space-y-3">
                {draftScenes.map((scene, idx) => (
                  <div key={idx} className="border border-indigo-200 rounded-xl p-4 bg-indigo-50/30 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-lagos-navy">
                          Cena {String(idx + 1).padStart(2, '0')}
                        </span>
                        <select
                          value={scene.sceneType}
                          onChange={(e) => {
                            const next = [...draftScenes];
                            next[idx] = { ...scene, sceneType: e.target.value as SceneType };
                            setDraftScenes(next);
                          }}
                          className="text-xs border border-slate-200 rounded-lg px-2 py-1 bg-white"
                        >
                          {SCENE_TYPES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <label className="text-[11px] text-slate-500">Duração (s):</label>
                        <input
                          type="number"
                          min={3}
                          max={60}
                          value={scene.durationSec}
                          onChange={(e) => {
                            const next = [...draftScenes];
                            next[idx] = { ...scene, durationSec: Math.max(3, Math.min(60, Number(e.target.value) || 5)) };
                            setDraftScenes(next);
                          }}
                          className="w-16 text-xs border border-slate-200 rounded-lg px-2 py-1 bg-white"
                        />
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => {
                            const next = [...draftScenes];
                            [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                            setDraftScenes(next);
                          }}
                          className="p-1 rounded border border-slate-200 bg-white disabled:opacity-40"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === draftScenes.length - 1}
                          onClick={() => {
                            const next = [...draftScenes];
                            [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                            setDraftScenes(next);
                          }}
                          className="p-1 rounded border border-slate-200 bg-white disabled:opacity-40"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        {draftScenes.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setDraftScenes(draftScenes.filter((_, i) => i !== idx))}
                            className="p-1 rounded border border-rose-200 text-rose-700 bg-white"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      <input
                        value={scene.onScreenTitle}
                        onChange={(e) => {
                          const next = [...draftScenes];
                          next[idx] = { ...scene, onScreenTitle: e.target.value, title: e.target.value };
                          setDraftScenes(next);
                        }}
                        placeholder="Título em tela"
                        className="text-xs rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white"
                      />
                      <input
                        value={scene.onScreenSubtitle}
                        onChange={(e) => {
                          const next = [...draftScenes];
                          next[idx] = { ...scene, onScreenSubtitle: e.target.value };
                          setDraftScenes(next);
                        }}
                        placeholder="Subtítulo"
                        className="text-xs rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white"
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={scene.narrationText}
                      onChange={(e) => {
                        const next = [...draftScenes];
                        next[idx] = { ...scene, narrationText: e.target.value };
                        setDraftScenes(next);
                      }}
                      className="w-full text-xs rounded-lg border border-slate-200 p-2 bg-white"
                    />
                  </div>
                ))}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() =>
                      setDraftScenes([
                        ...draftScenes,
                        {
                          sceneNumber: draftScenes.length + 1,
                          sceneType: 'EXECUTIVE_SUMMARY',
                          title: 'Nova Cena',
                          narrationText: 'Síntese adicional validada pela equipe Lagos.',
                          onScreenTitle: 'Destaque Adicional',
                          onScreenSubtitle: 'Dados validados',
                          durationSec: 6,
                          sourceCitation: 'Edição manual do analista',
                          lockedIndicators: [],
                          visualData: {},
                        },
                      ])
                    }
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-lagos-navy inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Adicionar Cena (RF-R04)
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingManually(false)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleSaveManualEdit}
                      className="px-4 py-1.5 rounded-lg bg-lagos-navy text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Save className="w-3.5 h-3.5" /> Salvar Edição Direta
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {displayedScript.scenesJson.map((scene) => (
                  <div
                    key={scene.sceneNumber}
                    className="border border-slate-200 rounded-xl p-4 bg-white"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="font-display font-bold text-sm text-lagos-navy">
                        {String(scene.sceneNumber).padStart(2, '0')} · {scene.title}
                      </div>
                      <span className="text-xs text-slate-400 font-medium">
                        {scene.durationSec}s
                      </span>
                    </div>
                    <p className="text-sm text-slate-800 bg-slate-50 rounded-lg p-3 border border-slate-100">
                      {scene.narrationText}
                    </p>
                    {scene.lockedIndicators.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 mt-2.5">
                        {scene.lockedIndicators.map((ind) => (
                          <span
                            key={ind.id}
                            className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-md bg-lagos-navy text-white"
                          >
                            <Lock className="w-3 h-3 text-lagos-cyan" />
                            {ind.label}: {ind.valueText}
                          </span>
                        ))}
                        <span className="text-[11px] text-slate-400">Dados travados na fonte</span>
                      </div>
                    )}
                    <div className="text-[11px] text-slate-400 mt-2">
                      Fonte: {scene.sourceCitation}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Assistente de Edição por Prompt (Sem Editor Manual!) */}
          <form
            onSubmit={handlePromptSubmit}
            className="bg-white rounded-2xl border border-indigo-200 p-5 shadow-sm space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-lagos-navy">
                <Sparkles className="w-4 h-4 text-lagos-cyan" />
                Editar Roteiro via Prompt (RF-R05)
              </div>
              <select
                value={targetScene}
                onChange={(e) => setTargetScene(e.target.value)}
                disabled={!canEdit || busy}
                className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-slate-50"
              >
                <option value="ALL">Roteiro completo</option>
                {displayedScript.scenesJson.map((s) => (
                  <option key={s.sceneNumber} value={String(s.sceneNumber)}>
                    Cena {String(s.sceneNumber).padStart(2, '0')} · {s.title}
                  </option>
                ))}
              </select>
            </div>

            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              disabled={!canEdit || busy}
              placeholder="Ex.: Deixe a abertura mais direta e executiva, mantendo os números do relatório intactos..."
              className="w-full rounded-xl border border-slate-200 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-lagos-navy/30"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Deixar abertura mais curta e direta',
                  'Usar tom mais executivo e formal',
                  'Tornar a explicação mais didática',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={!canEdit || busy}
                    onClick={() => setPrompt(preset)}
                    className="text-[11px] px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700"
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <button
                type="submit"
                disabled={!canEdit || busy || prompt.trim().length < 4}
                className="px-4 py-2 rounded-xl bg-lagos-navy text-white text-sm font-semibold hover:bg-lagos-deep disabled:opacity-45 flex items-center gap-2"
              >
                <Send className="w-4 h-4" />
                {busy ? 'Aplicando...' : 'Aplicar via Prompt'}
              </button>
            </div>
          </form>

          <VersionComparePanel
            projectId={projectId}
            productionId={productionId}
            versions={scripts}
          />
        </div>

        {/* Preview Remotion ao vivo + Aprovação do Roteiro (RF-V03) */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-slate-900">
                Preview Remotion (Co-branding Ativo)
              </h3>
              <span className="text-xs text-slate-500">16:9 · Full HD</span>
            </div>

            <div className="rounded-xl overflow-hidden border border-slate-200 bg-lagos-deep aspect-video">
              <Player
                component={MonthlyReportVideo}
                durationInFrames={totalFrames}
                compositionWidth={VIDEO_WIDTH}
                compositionHeight={VIDEO_HEIGHT}
                fps={VIDEO_FPS}
                controls
                style={{ width: '100%', height: '100%' }}
                inputProps={{
                  projectName,
                  clientName,
                  productionTitle,
                  referencePeriod,
                  periodicity,
                  visualStyle,
                  avatarMode,
                  heygenAvatarId,
                  brandKit,
                  scenes: displayedScript.scenesJson,
                  showCaptions: true,
                }}
              />
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-start gap-2">
              <Lock className="w-4 h-4 text-lagos-navy shrink-0 mt-0.5" />
              <div>
                <strong>Identidade {clientName} + Lagos aplicada automaticamente.</strong> Os valores numéricos vêm da base validada e não são alterados por prompt.
              </div>
            </div>

            <div className="pt-2 flex flex-col gap-2.5">
              {activeScript?.approvalStatus !== 'APPROVED' ? (
                <button
                  type="button"
                  disabled={!canApprove || busy}
                  onClick={handleApproveScript}
                  className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-45 flex items-center justify-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {canApprove
                    ? `Aprovar Roteiro v${activeScript?.versionNumber} (RF-V03)`
                    : 'Aguardando perfil Aprovador para liberar renderização'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onGoToVoice}
                  className="w-full py-2.5 px-4 rounded-xl bg-lagos-navy hover:bg-lagos-deep text-white text-sm font-semibold flex items-center justify-center gap-2"
                >
                  Continuar para Voz e Renderização →
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
