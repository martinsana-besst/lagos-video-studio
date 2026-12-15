'use client';
/**
 * Passo 2 (parte 1): Edição livre de cenas, assistente de IA por prompt, prévia Remotion
 * em tempo real, controle de velocidade de narração (global e por cena), comparação de versões
 * e aprovação do roteiro para renderização.
 */

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Player } from '@remotion/player';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  Wand2,
} from 'lucide-react';
import {
  clampSpeechRate,
  computeEffectiveSceneDurationSec,
  SCENE_TYPES,
  SPEECH_RATE_MAX,
  SPEECH_RATE_MIN,
  SPEECH_RATE_PRESETS,
  SPEECH_RATE_STEP,
  type AvatarMode,
  type BrandKit,
  type Periodicity,
  type SceneType,
  type ScriptScene,
  type VisualStyle,
} from '@lagos/shared';
import { calculateTotalFrames, MonthlyReportVideo, VIDEO_FPS, VIDEO_HEIGHT, VIDEO_WIDTH } from '@lagos/video-engine';
import { apiFetch, ApiError, getStoredToken } from '@/lib/api';
import { formatSceneType, formatStatus } from '@/lib/i18n';
import { useLanguage } from './LanguageProvider';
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

interface PromptSuggestionItem {
  id: string;
  title: string;
  category: string;
  prompt: string;
  rationale: string;
  targetSceneNumber?: number;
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
  defaultVoiceId?: string;
  initialSpeechRate?: number;
  avatarMode?: AvatarMode;
  heygenAvatarId?: string | null;
  brandKit: BrandKit;
  scripts: ScriptVersionItem[];
  canEdit: boolean;
  canApprove: boolean;
  onRefresh: () => Promise<void>;
  onGoToVoice?: () => void;
}

/**
 * Editor interativo de roteiro em cenas com preview ao vivo e amostra de voz natural PT-BR.
 */
export function Step2PromptScript({
  projectId,
  productionId,
  projectName,
  clientName,
  productionTitle,
  referencePeriod,
  periodicity = 'MONTHLY',
  visualStyle,
  defaultVoiceId = 'EXAVITQu4vr4xnSDxMaL',
  initialSpeechRate = 1.0,
  avatarMode = 'NONE',
  heygenAvatarId = null,
  brandKit,
  scripts,
  canEdit,
  canApprove,
  onRefresh,
}: Step2Props) {
  const router = useRouter();
  const { lang } = useLanguage();
  const activeScript = scripts[0] ?? null;
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('');
  const [targetScene, setTargetScene] = useState<string>('ALL');
  const [draftScenes, setDraftScenes] = useState<ScriptScene[]>([]);
  const [speechRate, setSpeechRate] = useState<number>(clampSpeechRate(initialSpeechRate));
  const [hasUnsavedSpeed, setHasUnsavedSpeed] = useState(false);
  const [hasUnsavedEdits, setHasUnsavedEdits] = useState(false);
  const [suggestions, setSuggestions] = useState<PromptSuggestionItem[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [speakingSceneNum, setSpeakingSceneNum] = useState<number | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Refs para controlar interrupção imediata e taxa de reprodução da amostra de áudio em curso
  const audioStopRef = useRef(false);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeAudioBaseRateRef = useRef<number>(1.0);

  const displayedScript =
    scripts.find((s) => s.id === selectedVersionId) ?? activeScript;

  // Sincroniza a velocidade global exibida quando a produção é recarregada do servidor
  useEffect(() => {
    setSpeechRate(clampSpeechRate(initialSpeechRate));
    setHasUnsavedSpeed(false);
  }, [initialSpeechRate]);

  // Clona as cenas da versão selecionada para edição local sem mutar o histórico salvo
  useEffect(() => {
    if (displayedScript) {
      setDraftScenes(displayedScript.scenesJson.map((s) => ({ ...s })));
      setHasUnsavedEdits(false);
    } else {
      setDraftScenes([]);
    }
  }, [displayedScript?.id, displayedScript?.versionNumber]);

  // Ajusta em tempo real a velocidade do áudio em reprodução preservando o timbre da voz
  useEffect(() => {
    const audio = activeAudioRef.current;
    if (!audio) return;
    const playingScene = draftScenes.find((s) => s.sceneNumber === speakingSceneNum);
    const targetEffective = clampSpeechRate(playingScene?.speechRate ?? speechRate);
    const relativeRate = Math.max(0.5, Math.min(2.0, targetEffective / Math.max(0.5, activeAudioBaseRateRef.current)));
    audio.preservesPitch = true;
    (audio as HTMLAudioElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = true;
    audio.playbackRate = relativeRate;
  }, [speechRate, draftScenes, speakingSceneNum]);

  /** Busca sugestões contextuais de prompts geradas pela API com base nos dados do cliente. */
  async function loadPromptSuggestions() {
    setLoadingSuggestions(true);
    try {
      const res = await apiFetch<{ suggestions: PromptSuggestionItem[] }>(
        `/api/projects/${projectId}/productions/${productionId}/prompt-suggestions`,
      );
      setSuggestions(res.suggestions ?? []);
    } catch {
      // ignora silenciosamente caso dados ainda estejam carregando
    } finally {
      setLoadingSuggestions(false);
    }
  }

  /** Interrompe imediatamente a pré-escuta sequencial das cenas e limpa o estado ativo. */
  function stopPreviewNarration() {
    audioStopRef.current = true;
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
    setSpeakingSceneNum(null);
  }

  // Carrega sugestões de prompt ao abrir a produção e interrompe o áudio ao desmontar
  useEffect(() => {
    void loadPromptSuggestions();
    return () => {
      stopPreviewNarration();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, productionId]);

  /** Reproduz sequencialmente a narração natural PT-BR das cenas respeitando a velocidade configurada. */
  async function playNaturalVoiceScenes(scenesToSpeak: ScriptScene[]) {
    if (scenesToSpeak.length === 0) return;
    stopPreviewNarration();
    audioStopRef.current = false;

    const token = getStoredToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    for (const sc of scenesToSpeak) {
      if (audioStopRef.current) break;
      setSpeakingSceneNum(sc.sceneNumber);
      const sceneSpeed = clampSpeechRate(sc.speechRate ?? speechRate);
      activeAudioBaseRateRef.current = sceneSpeed;
      try {
        const res = await fetch(`/api/projects/${projectId}/voice-preview`, {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({
            voiceId: defaultVoiceId,
            text: sc.narrationText,
            speed: sceneSpeed,
          }),
        });
        if (!res.ok || audioStopRef.current) break;
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.preservesPitch = true;
        (audio as HTMLAudioElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = true;
        audio.playbackRate = 1.0;
        activeAudioRef.current = audio;

        await new Promise<void>((resolve) => {
          audio.onended = () => {
            URL.revokeObjectURL(url);
            resolve();
          };
          audio.onerror = () => {
            URL.revokeObjectURL(url);
            resolve();
          };
          audio.onpause = () => {
            URL.revokeObjectURL(url);
            resolve();
          };
          audio.play().catch(() => resolve());
        });
      } catch {
        break;
      }
    }

    setSpeakingSceneNum(null);
    activeAudioRef.current = null;
  }

  /** Salva as edições manuais das cenas (textos, ordem, tipo, duração e velocidade) como nova versão. */
  async function handleSaveDirectEdits() {
    if (draftScenes.length === 0) return;
    setBusy(true);
    setError(null);
    setSavedNotice(null);
    try {
      await apiFetch(
        `/api/projects/${projectId}/productions/${productionId}/scripts/manual-edit`,
        {
          method: 'PUT',
          body: JSON.stringify({
            scenes: draftScenes.map((s, idx) => ({ ...s, sceneNumber: idx + 1 })),
            speechRate,
            changeSummary:
              lang === 'en'
                ? 'Script scenes updated directly by analyst'
                : 'Cenas do roteiro atualizadas diretamente pelo analista',
          }),
        },
      );
      setHasUnsavedEdits(false);
      setHasUnsavedSpeed(false);
      setSelectedVersionId(null);
      setSavedNotice(
        lang === 'en'
          ? 'Script changes saved and preview updated!'
          : 'Alterações do roteiro salvas! Pré-visualização e duração atualizadas.',
      );
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : lang === 'en'
            ? 'Error saving script edits'
            : 'Erro ao salvar alterações do roteiro',
      );
    } finally {
      setBusy(false);
    }
  }

  /** Persiste a velocidade global e as velocidades individuais por cena para a renderização final. */
  async function handleApplySpeechRate() {
    setBusy(true);
    setError(null);
    setSavedNotice(null);
    try {
      const sceneRates: Record<string, number | null> = {};
      for (const sc of draftScenes) {
        sceneRates[String(sc.sceneNumber)] =
          sc.speechRate !== undefined && sc.speechRate !== null
            ? clampSpeechRate(sc.speechRate)
            : null;
      }
      await apiFetch(`/api/projects/${projectId}/productions/${productionId}/speech-rate`, {
        method: 'PATCH',
        body: JSON.stringify({
          speechRate: clampSpeechRate(speechRate),
          sceneRates,
        }),
      });
      setHasUnsavedSpeed(false);
      setSavedNotice(
        lang === 'en'
          ? `Narration speed ${speechRate.toFixed(2)}x saved for rendering!`
          : `Velocidade ${speechRate.toFixed(2)}x aplicada e salva para a renderização do vídeo!`,
      );
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : lang === 'en'
            ? 'Error saving narration speed'
            : 'Erro ao salvar velocidade da narração',
      );
    } finally {
      setBusy(false);
    }
  }

  /** Limpa o roteiro atual permitindo gerar um novo conjunto de cenas a partir dos dados validados. */
  async function handleClearScript() {
    setBusy(true);
    setError(null);
    setSavedNotice(null);
    try {
      await apiFetch(`/api/projects/${projectId}/productions/${productionId}/scripts`, {
        method: 'DELETE',
      });
      setConfirmClearOpen(false);
      setSelectedVersionId(null);
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : lang === 'en'
            ? 'Error clearing script'
            : 'Erro ao limpar roteiro',
      );
    } finally {
      setBusy(false);
    }
  }

  /** Desdobra a produção atual em um pacote modular de 5 vídeos e navega para o painel da série. */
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
      setError(
        err instanceof ApiError
          ? err.message
          : lang === 'en'
            ? 'Error generating modular 5-video series'
            : 'Erro ao gerar pacote modular de 5 vídeos',
      );
      setBusy(false);
    }
  }

  /** Envia uma instrução em linguagem natural para a IA ajustar o roteiro completo ou uma cena. */
  async function executePromptInstruction(instruction: string, sceneNum?: string) {
    if (!instruction.trim()) return;
    setBusy(true);
    setError(null);
    setSavedNotice(null);
    const chosenScene = sceneNum ?? targetScene;
    try {
      await apiFetch(`/api/projects/${projectId}/productions/${productionId}/prompt-edit`, {
        method: 'POST',
        body: JSON.stringify({
          prompt: instruction.trim(),
          targetSceneNumber: chosenScene === 'ALL' ? undefined : Number(chosenScene),
        }),
      });
      setPrompt('');
      setSelectedVersionId(null);
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : lang === 'en'
            ? 'Error editing script with AI'
            : 'Erro ao editar roteiro via IA',
      );
    } finally {
      setBusy(false);
    }
  }

  async function handlePromptSubmit(e: React.FormEvent) {
    e.preventDefault();
    await executePromptInstruction(prompt);
  }

  /** Aprova o roteiro vigente (salvando pendências manuais antes, se houver) para liberar a renderização. */
  async function handleApproveScript() {
    if (hasUnsavedEdits) {
      await handleSaveDirectEdits();
    }
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/projects/${projectId}/productions/${productionId}/approve-script`, {
        method: 'POST',
      });
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : lang === 'en'
            ? 'Error approving script'
            : 'Erro ao aprovar roteiro',
      );
    } finally {
      setBusy(false);
    }
  }

  if (!displayedScript) {
    return (
      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-8 text-center text-slate-600 dark:text-[#94A3B8]">
        {lang === 'en'
          ? 'Validate the source data in Step 1 and generate the scene script to edit and preview here.'
          : 'Valide os dados no Passo 1 e clique em "Gerar Roteiro em Cenas com IA" para editar e visualizar aqui.'}
      </div>
    );
  }

  // Recalcula a duração efetiva de cada cena considerando a velocidade de fala aplicada
  const previewScenes = draftScenes.length > 0 ? draftScenes : displayedScript.scenesJson;
  const scaledPreviewScenes = previewScenes.map((s) => ({
    ...s,
    durationSec: computeEffectiveSceneDurationSec(s.durationSec, speechRate, s.speechRate),
  }));
  const totalFrames = calculateTotalFrames(scaledPreviewScenes, VIDEO_FPS);
  const totalSec = Number(
    scaledPreviewScenes.reduce((acc, s) => acc + Math.max(1, s.durationSec), 0).toFixed(1),
  );

  return (
    <div className="space-y-6">
      {error && (
        <div className="bg-red-50 dark:bg-rose-950/50 border border-red-200 dark:border-rose-800 text-red-800 dark:text-rose-200 px-4 py-3 rounded-xl text-sm">
          {error}
        </div>
      )}
      {savedNotice && (
        <div className="bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 px-4 py-3 rounded-xl text-sm">
          {savedNotice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-5">
          {/* Painel de Sugestões Inteligentes de Prompts (IA) */}
          <div className="bg-white dark:bg-[#111827] rounded-2xl border border-indigo-200 dark:border-[#2D3748] p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 text-sm font-bold text-lagos-navy dark:text-lagos-cyan">
                  <Wand2 className="w-4 h-4 text-lagos-cyan" />
                  {lang === 'en'
                    ? 'Smart AI Prompt Suggestions'
                    : 'Sugestões Inteligentes de Prompts (IA)'}
                </div>
                <p className="text-xs text-slate-500 dark:text-[#94A3B8]">
                  {lang === 'en'
                    ? `Contextualized to ${clientName} (${referencePeriod}). Click to fill or run directly.`
                    : `Contextualizadas aos dados de ${clientName} (${referencePeriod}). Clique para preencher ou execute direto.`}
                </p>
              </div>
              <button
                type="button"
                disabled={loadingSuggestions}
                onClick={() => void loadPromptSuggestions()}
                className="text-xs font-semibold px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#2D3748] hover:bg-slate-50 dark:hover:bg-[#1E293B] text-slate-600 dark:text-[#94A3B8] inline-flex items-center gap-1"
              >
                <RefreshCw className={`w-3 h-3 ${loadingSuggestions ? 'animate-spin' : ''}`} />
                {lang === 'en' ? 'Refresh' : 'Atualizar'}
              </button>
            </div>

            {suggestions.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {suggestions.map((sug) => (
                  <div
                    key={sug.id}
                    onClick={() => {
                      setPrompt(sug.prompt);
                      setTargetScene(sug.targetSceneNumber ? String(sug.targetSceneNumber) : 'ALL');
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        setPrompt(sug.prompt);
                        setTargetScene(sug.targetSceneNumber ? String(sug.targetSceneNumber) : 'ALL');
                      }
                    }}
                    className="cursor-pointer text-left rounded-xl border border-slate-200 dark:border-[#2D3748] hover:border-lagos-cyan bg-slate-50 dark:bg-[#1E293B] p-3 space-y-1.5 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-sky-950 text-lagos-navy dark:text-sky-300">
                        {sug.category}
                      </span>
                      {canEdit && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={(e) => {
                            e.stopPropagation();
                            void executePromptInstruction(
                              sug.prompt,
                              sug.targetSceneNumber ? String(sug.targetSceneNumber) : 'ALL',
                            );
                          }}
                          className="text-[11px] font-bold text-lagos-cyan hover:underline disabled:opacity-40"
                        >
                          {lang === 'en' ? 'Run →' : 'Executar →'}
                        </button>
                      )}
                    </div>
                    <div className="text-xs font-bold text-slate-900 dark:text-[#F8FAFC]">{sug.title}</div>
                    <div className="text-[11px] text-slate-500 dark:text-[#94A3B8] line-clamp-2">{sug.rationale}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Assistente complementar de Edição com IA (Prompt) */}
          <form
            onSubmit={handlePromptSubmit}
            className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-5 shadow-sm space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-lagos-navy dark:text-lagos-cyan">
                <Sparkles className="w-4 h-4 text-lagos-cyan" />
                {lang === 'en' ? 'Edit with AI (Prompt)' : 'Editar com IA (Prompt)'}
              </div>
              <select
                value={targetScene}
                onChange={(e) => setTargetScene(e.target.value)}
                disabled={!canEdit || busy}
                className="text-xs border border-slate-200 dark:border-[#2D3748] rounded-lg px-2.5 py-1.5 bg-slate-50 dark:bg-[#090D16]"
              >
                <option value="ALL">
                  {lang === 'en' ? 'Full script' : 'Roteiro completo'}
                </option>
                {previewScenes.map((s, idx) => (
                  <option key={idx} value={String(idx + 1)}>
                    {lang === 'en' ? 'Scene' : 'Cena'} {String(idx + 1).padStart(2, '0')} · {s.title}
                  </option>
                ))}
              </select>
            </div>

            <textarea
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              disabled={!canEdit || busy}
              placeholder={
                lang === 'en'
                  ? 'e.g. Make the opening more executive and direct while keeping all report numbers intact...'
                  : 'Ex.: Deixe a abertura mais direta e executiva, mantendo os números do relatório intactos...'
              }
              className="w-full rounded-xl border border-slate-200 dark:border-[#2D3748] bg-white dark:bg-[#090D16] p-3 text-sm focus:outline-none focus:ring-2 focus:ring-lagos-cyan/40"
            />

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!canEdit || busy || prompt.trim().length < 4}
                className="px-4 py-2 rounded-xl bg-lagos-navy hover:bg-lagos-deep text-white text-xs font-semibold disabled:opacity-45 flex items-center gap-2"
              >
                <Send className="w-3.5 h-3.5" />
                {busy
                  ? lang === 'en'
                    ? 'Applying...'
                    : 'Aplicando...'
                  : lang === 'en'
                    ? 'Apply with AI'
                    : 'Aplicar com IA'}
              </button>
            </div>
          </form>

          {/* Seção "Roteiro & Cenas" 100% visível e editável */}
          <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display font-bold text-lg text-slate-900 dark:text-[#F8FAFC]">
                  {lang === 'en'
                    ? `Script & Scenes · v${displayedScript.versionNumber}`
                    : `Roteiro & Cenas · v${displayedScript.versionNumber}`}
                </h2>
                <p className="text-xs text-slate-500 dark:text-[#94A3B8]">
                  {lang === 'en'
                    ? 'Edit narration, on-screen text, duration, reorder, or remove any scene freely.'
                    : 'Edite livremente o texto da narração, texto na tela, duração, reordene ou exclua qualquer cena.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canEdit && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleGenerateSeriesPackage}
                    className="text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-sky-950/60 hover:bg-indigo-100 text-lagos-navy dark:text-sky-300 border border-indigo-200 dark:border-sky-800 inline-flex items-center gap-1"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    {lang === 'en' ? '5-Video Package' : 'Pacote 5 Vídeos'}
                  </button>
                )}
                <select
                  value={displayedScript.id}
                  onChange={(e) => setSelectedVersionId(e.target.value)}
                  className="text-xs border border-slate-200 dark:border-[#2D3748] rounded-lg px-2.5 py-1.5 bg-slate-50 dark:bg-[#090D16]"
                >
                  {scripts.map((sv) => (
                    <option key={sv.id} value={sv.id}>
                      v{sv.versionNumber} ({formatStatus(sv.approvalStatus, lang)})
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
                  {formatStatus(displayedScript.approvalStatus, lang)}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-[#1E293B] border border-slate-200 dark:border-[#2D3748] px-3.5 py-2.5 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-[#F8FAFC]">
                <Clock className="w-3.5 h-3.5 text-lagos-cyan" />
                {previewScenes.length} {lang === 'en' ? 'scenes' : 'cenas'} ·{' '}
                {lang === 'en' ? 'Total estimated time' : 'Tempo total calculado'}:{' '}
                <strong className="text-lagos-navy dark:text-lagos-cyan">
                  {totalSec.toFixed(1)}s
                </strong>
              </span>
              {hasUnsavedEdits && (
                <span className="text-amber-700 dark:text-amber-300 font-semibold">
                  {lang === 'en' ? 'Unsaved changes' : 'Alterações não salvas'}
                </span>
              )}
            </div>

            <div className="space-y-3">
              {previewScenes.map((scene, idx) => (
                <div
                  key={`${idx}-${scene.sceneNumber}`}
                  className="border border-slate-200 dark:border-[#2D3748] rounded-xl p-4 bg-slate-50/60 dark:bg-[#1E293B] space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-lagos-navy text-white">
                        {lang === 'en' ? 'Scene' : 'Cena'} {String(idx + 1).padStart(2, '0')}
                      </span>
                      {canEdit ? (
                        <select
                          value={scene.sceneType}
                          onChange={(e) => {
                            const next = [...draftScenes];
                            next[idx] = { ...scene, sceneType: e.target.value as SceneType };
                            setDraftScenes(next);
                            setHasUnsavedEdits(true);
                          }}
                          className="text-xs border border-slate-200 dark:border-[#2D3748] rounded-lg px-2 py-1 bg-white dark:bg-[#090D16]"
                        >
                          {SCENE_TYPES.map((st) => (
                            <option key={st} value={st}>
                              {formatSceneType(st, lang)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-xs font-semibold text-slate-600 dark:text-[#94A3B8]">
                          {formatSceneType(scene.sceneType, lang)}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <label className="text-[11px] text-slate-500 dark:text-[#94A3B8]">
                        {lang === 'en' ? 'Duration (s):' : 'Duração (s):'}
                      </label>
                      {canEdit ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={3}
                            max={90}
                            step={0.5}
                            value={scene.durationSec}
                            onChange={(e) => {
                              const next = [...draftScenes];
                              next[idx] = {
                                ...scene,
                                durationSec: Math.max(3, Math.min(90, Number(e.target.value) || 5)),
                              };
                              setDraftScenes(next);
                              setHasUnsavedEdits(true);
                            }}
                            className="w-16 text-xs border border-slate-200 dark:border-[#2D3748] rounded-lg px-2 py-1 bg-white dark:bg-[#090D16]"
                          />
                          {Math.abs((scene.speechRate ?? speechRate) - 1.0) >= 0.01 && (
                            <span className="text-[11px] font-bold text-lagos-navy dark:text-lagos-cyan">
                              → {computeEffectiveSceneDurationSec(scene.durationSec, speechRate, scene.speechRate).toFixed(1)}s
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs font-semibold">
                          {computeEffectiveSceneDurationSec(scene.durationSec, speechRate, scene.speechRate).toFixed(1)}s
                        </span>
                      )}

                      {canEdit && (
                        <select
                          aria-label={lang === 'en' ? 'Scene speed' : 'Velocidade da cena'}
                          value={
                            scene.speechRate !== null && scene.speechRate !== undefined
                              ? scene.speechRate.toFixed(2)
                              : 'INHERIT'
                          }
                          onChange={(e) => {
                            const val = e.target.value;
                            const next = [...draftScenes];
                            next[idx] = {
                              ...scene,
                              speechRate: val === 'INHERIT' ? null : clampSpeechRate(Number(val)),
                            };
                            setDraftScenes(next);
                            setHasUnsavedEdits(true);
                            setHasUnsavedSpeed(true);
                          }}
                          className="text-[11px] border border-slate-200 dark:border-[#2D3748] rounded-lg px-2 py-1 bg-white dark:bg-[#090D16] text-slate-700 dark:text-[#F8FAFC]"
                        >
                          <option value="INHERIT">
                            {lang === 'en'
                              ? `Global (${speechRate.toFixed(2)}x)`
                              : `Padrão (${speechRate.toFixed(2)}x)`}
                          </option>
                          {SPEECH_RATE_PRESETS.map((p) => (
                            <option key={p.value} value={p.value.toFixed(2)}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          speakingSceneNum === scene.sceneNumber
                            ? stopPreviewNarration()
                            : void playNaturalVoiceScenes([scene])
                        }
                        title={lang === 'en' ? 'Listen to scene voice' : 'Ouvir voz desta cena'}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-[#2D3748] bg-white dark:bg-[#111827] hover:bg-indigo-50 text-lagos-navy dark:text-lagos-cyan"
                      >
                        {speakingSceneNum === scene.sceneNumber ? (
                          <Square className="w-3.5 h-3.5 text-rose-500" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {canEdit && (
                        <>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => {
                              const next = [...draftScenes];
                              [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                              setDraftScenes(next);
                              setHasUnsavedEdits(true);
                            }}
                            title={lang === 'en' ? 'Move up' : 'Subir cena'}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-[#2D3748] bg-white dark:bg-[#111827] disabled:opacity-35"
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
                              setHasUnsavedEdits(true);
                            }}
                            title={lang === 'en' ? 'Move down' : 'Descer cena'}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-[#2D3748] bg-white dark:bg-[#111827] disabled:opacity-35"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          {draftScenes.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                setDraftScenes(draftScenes.filter((_, i) => i !== idx));
                                setHasUnsavedEdits(true);
                              }}
                              title={lang === 'en' ? 'Delete scene' : 'Excluir cena'}
                              className="px-2 py-1 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-[11px] font-semibold inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">
                                {lang === 'en' ? 'Delete scene' : 'Excluir cena'}
                              </span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 dark:text-[#94A3B8] mb-1">
                        {lang === 'en' ? 'Scene Title / On-Screen Heading' : 'Título / Texto na tela'}
                      </label>
                      <input
                        disabled={!canEdit}
                        value={scene.onScreenTitle}
                        onChange={(e) => {
                          const next = [...draftScenes];
                          next[idx] = { ...scene, onScreenTitle: e.target.value, title: e.target.value };
                          setDraftScenes(next);
                          setHasUnsavedEdits(true);
                        }}
                        className="w-full text-xs rounded-lg border border-slate-200 dark:border-[#2D3748] px-2.5 py-2 bg-white dark:bg-[#090D16] font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 dark:text-[#94A3B8] mb-1">
                        {lang === 'en' ? 'On-Screen Subtitle' : 'Subtítulo visual'}
                      </label>
                      <input
                        disabled={!canEdit}
                        value={scene.onScreenSubtitle}
                        onChange={(e) => {
                          const next = [...draftScenes];
                          next[idx] = { ...scene, onScreenSubtitle: e.target.value };
                          setDraftScenes(next);
                          setHasUnsavedEdits(true);
                        }}
                        className="w-full text-xs rounded-lg border border-slate-200 dark:border-[#2D3748] px-2.5 py-2 bg-white dark:bg-[#090D16]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-[#94A3B8] mb-1">
                      {lang === 'en' ? 'Narration Text' : 'Texto da narração'}
                    </label>
                    <textarea
                      rows={2}
                      disabled={!canEdit}
                      value={scene.narrationText}
                      onChange={(e) => {
                        const next = [...draftScenes];
                        next[idx] = { ...scene, narrationText: e.target.value };
                        setDraftScenes(next);
                        setHasUnsavedEdits(true);
                      }}
                      className="w-full text-sm rounded-lg border border-slate-200 dark:border-[#2D3748] p-2.5 bg-white dark:bg-[#090D16]"
                    />
                  </div>

                  {scene.lockedIndicators.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      {scene.lockedIndicators.map((ind) => (
                        <span
                          key={ind.id}
                          className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-md bg-lagos-navy text-white"
                        >
                          <Lock className="w-3 h-3 text-lagos-cyan" />
                          {ind.label}: {ind.valueText}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="text-[11px] text-slate-400 dark:text-[#94A3B8]">
                    {lang === 'en' ? 'Source' : 'Fonte'}: {scene.sourceCitation}
                  </div>
                </div>
              ))}
            </div>

            {canEdit && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-[#2D3748]">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDraftScenes([
                        ...draftScenes,
                        {
                          sceneNumber: draftScenes.length + 1,
                          sceneType: 'EXECUTIVE_SUMMARY',
                          title: lang === 'en' ? 'New Scene' : 'Nova Cena',
                          narrationText:
                            lang === 'en'
                              ? 'Additional highlight validated by the Lagos analytics team.'
                              : 'Destaque adicional validado pela equipe Lagos Data Intelligence.',
                          onScreenTitle: lang === 'en' ? 'Additional Highlight' : 'Destaque Adicional',
                          onScreenSubtitle: lang === 'en' ? 'Validated data' : 'Dados validados',
                          durationSec: 6,
                          sourceCitation: lang === 'en' ? 'Analyst edit' : 'Inclusão do analista',
                          lockedIndicators: [],
                          visualData: {},
                        },
                      ]);
                      setHasUnsavedEdits(true);
                    }}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#2D3748] bg-white dark:bg-[#1E293B] text-xs font-semibold text-lagos-navy dark:text-lagos-cyan inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {lang === 'en' ? 'Add Scene' : 'Adicionar Cena'}
                  </button>

                  {!confirmClearOpen ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmClearOpen(true)}
                      className="px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {lang === 'en' ? 'Clear / Delete Script' : 'Limpar / Apagar Roteiro'}
                    </button>
                  ) : (
                    <div className="inline-flex items-center gap-1.5 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-xl px-2.5 py-1">
                      <span className="text-[11px] font-semibold text-rose-800 dark:text-rose-200">
                        {lang === 'en' ? 'Confirm clear?' : 'Confirmar limpeza?'}
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleClearScript()}
                        className="px-2 py-0.5 rounded bg-rose-600 text-white text-[11px] font-bold"
                      >
                        {lang === 'en' ? 'Yes' : 'Sim'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearOpen(false)}
                        className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-600 text-[11px]"
                      >
                        {lang === 'en' ? 'No' : 'Não'}
                      </button>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSaveDirectEdits}
                  className="px-4 py-2 rounded-xl bg-lagos-navy hover:bg-lagos-deep text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {lang === 'en' ? 'Save Script Changes' : 'Salvar Alterações do Roteiro'}
                </button>
              </div>
            )}
          </div>

          <VersionComparePanel
            projectId={projectId}
            productionId={productionId}
            versions={scripts}
          />
        </div>

        {/* Coluna Direita: Preview Remotion + Amostra Natural + Aprovação do Roteiro */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display font-bold text-slate-900 dark:text-[#F8FAFC]">
                {lang === 'en' ? 'Live Motion Preview' : 'Pré-visualização do Roteiro'}
              </h3>
              <div className="flex items-center gap-2">
                {speakingSceneNum !== null ? (
                  <button
                    type="button"
                    onClick={stopPreviewNarration}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold"
                  >
                    <Square className="w-3 h-3" />
                    {lang === 'en'
                      ? `Stop (Scene ${speakingSceneNum})`
                      : `Parar (Cena ${speakingSceneNum})`}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void playNaturalVoiceScenes(scaledPreviewScenes)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-sky-950 border border-indigo-200 dark:border-sky-800 text-lagos-navy dark:text-sky-300 text-xs font-semibold"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-lagos-cyan" />
                    {lang === 'en' ? 'Listen Natural Voice' : 'Ouvir Narração Natural'}
                  </button>
                )}
                <span className="text-xs text-slate-500 dark:text-[#94A3B8]">Full HD</span>
              </div>
            </div>

            <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-[#2D3748] bg-lagos-deep aspect-video">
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
                  scenes: scaledPreviewScenes,
                  showCaptions: true,
                }}
              />
            </div>

            {/* Controle de Velocidade da Narração e Ritmo das Cenas */}
            <div className="rounded-xl bg-slate-50 dark:bg-[#1E293B] border border-slate-200 dark:border-[#2D3748] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-800 dark:text-[#F8FAFC]">
                  {lang === 'en' ? 'Narration & Scene Pace' : 'Velocidade da Narração / Ritmo'}
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="px-2.5 py-0.5 rounded-full bg-lagos-navy text-white font-bold">
                    {lang === 'en' ? 'Speed' : 'Velocidade'}: {speechRate.toFixed(2)}x
                  </span>
                  <span className="font-mono font-semibold text-slate-600 dark:text-[#94A3B8]">
                    {lang === 'en' ? 'Total' : 'Tempo total'}: {totalSec.toFixed(1)}s
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {SPEECH_RATE_PRESETS.map((preset) => {
                  const active = Math.abs(speechRate - preset.value) < 0.01;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      disabled={!canEdit}
                      onClick={() => {
                        setSpeechRate(preset.value);
                        setHasUnsavedSpeed(true);
                      }}
                      title={lang === 'en' ? preset.hintEn : preset.hintPt}
                      className={`px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors disabled:opacity-50 ${
                        active
                          ? 'bg-lagos-navy text-white border-lagos-navy'
                          : 'bg-white dark:bg-[#111827] text-slate-700 dark:text-[#F8FAFC] border-slate-200 dark:border-[#2D3748] hover:border-lagos-cyan'
                      }`}
                    >
                      {preset.label}
                      {preset.value === 1.0 && (
                        <span className="ml-1 opacity-75">
                          ({lang === 'en' ? 'Normal' : 'Normal'})
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!canEdit || speechRate <= SPEECH_RATE_MIN}
                  onClick={() => {
                    setSpeechRate(clampSpeechRate(speechRate - SPEECH_RATE_STEP));
                    setHasUnsavedSpeed(true);
                  }}
                  className="px-2 py-1 rounded-lg border border-slate-200 dark:border-[#2D3748] bg-white dark:bg-[#111827] text-xs font-bold text-slate-700 dark:text-[#F8FAFC] disabled:opacity-40"
                >
                  -0.05x
                </button>
                <input
                  type="range"
                  aria-label={lang === 'en' ? 'Narration speed' : 'Velocidade da narração'}
                  min={SPEECH_RATE_MIN}
                  max={SPEECH_RATE_MAX}
                  step={SPEECH_RATE_STEP}
                  disabled={!canEdit}
                  value={speechRate}
                  onChange={(e) => {
                    setSpeechRate(clampSpeechRate(Number(e.target.value)));
                    setHasUnsavedSpeed(true);
                  }}
                  className="flex-1 accent-lagos-navy"
                />
                <button
                  type="button"
                  disabled={!canEdit || speechRate >= SPEECH_RATE_MAX}
                  onClick={() => {
                    setSpeechRate(clampSpeechRate(speechRate + SPEECH_RATE_STEP));
                    setHasUnsavedSpeed(true);
                  }}
                  className="px-2 py-1 rounded-lg border border-slate-200 dark:border-[#2D3748] bg-white dark:bg-[#111827] text-xs font-bold text-slate-700 dark:text-[#F8FAFC] disabled:opacity-40"
                >
                  +0.05x
                </button>
              </div>

              {canEdit && (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-500 dark:text-[#94A3B8]">
                    {hasUnsavedSpeed
                      ? lang === 'en'
                        ? 'Unsaved speed adjustment'
                        : 'Ajuste de velocidade pendente de aplicação'
                      : lang === 'en'
                        ? 'Synced with preview, captions & final render'
                        : 'Sincronizado com prévia, legendas e render final'}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApplySpeechRate()}
                    className="px-3 py-1.5 rounded-lg bg-lagos-navy hover:bg-lagos-deep text-white text-xs font-bold disabled:opacity-50"
                  >
                    {lang === 'en' ? 'Apply Speed to Video' : 'Aplicar Velocidade ao Vídeo'}
                  </button>
                </div>
              )}
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1E293B] border border-slate-200 dark:border-[#2D3748] text-xs text-slate-600 dark:text-[#94A3B8] flex items-start gap-2">
              <Lock className="w-4 h-4 text-lagos-navy dark:text-lagos-cyan shrink-0 mt-0.5" />
              <div>
                <strong className="text-slate-900 dark:text-[#F8FAFC]">
                  {clientName} + Lagos
                </strong>{' '}
                {lang === 'en'
                  ? 'co-branding active on every scene. Source numbers stay protected.'
                  : 'aplicado em todas as cenas. Indicadores numéricos permanecem travados na fonte.'}
              </div>
            </div>

            <div className="pt-1 flex flex-col gap-2.5">
              {activeScript?.approvalStatus !== 'APPROVED' ? (
                <button
                  type="button"
                  disabled={!canApprove || busy}
                  onClick={handleApproveScript}
                  className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-45 flex items-center justify-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {canApprove
                    ? lang === 'en'
                      ? `Approve Script v${activeScript?.versionNumber}`
                      : `Aprovar Roteiro v${activeScript?.versionNumber}`
                    : lang === 'en'
                      ? 'Waiting for Approver role'
                      : 'Aguardando perfil Aprovador'}
                </button>
              ) : (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4" />
                  {lang === 'en'
                    ? 'Script approved! Configure voice, style, and render below.'
                    : 'Roteiro aprovado! Configure a voz, o apresentador e dispare a renderização abaixo.'}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
