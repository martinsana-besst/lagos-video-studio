'use client';
/**
 * Passo 2 (parte 2): Configuração de voz natural PT-BR, formato de saída, estilo visual,
 * apresentador/avatar, auto-ducking e acompanhamento da fila de renderização.
 */

import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Film,
  Loader2,
  Lock,
  MonitorPlay,
  Play,
  Sparkles,
  UserCheck,
  UserSquare2,
  Volume2,
} from 'lucide-react';
import {
  ASPECT_RATIOS,
  AVATAR_PLACEMENTS,
  ELEVENLABS_PTBR_VOICES,
  LIGHT_PRESENCE_MODES,
  OUTPUT_FORMATS,
  RENDER_VERSIONS,
  VISUAL_STYLES,
  type AspectRatio,
  type AvatarMode,
  type AvatarPlacement,
  type LightPresenceMode,
  type OutputFormat,
  type RenderVersion,
  type VisualStyle,
} from '@lagos/shared';
import { apiFetch, ApiError, getStoredToken } from '@/lib/api';
import { formatOutputFormat, formatStatus, formatVisualStyle } from '@/lib/i18n';
import { useLanguage } from './LanguageProvider';

interface RenderJobItem {
  id: string;
  scriptVersionId: string;
  voiceId: string;
  visualStyle: string;
  outputFormat?: string;
  avatarMode?: string;
  autoDucking: boolean;
  status: string;
  progress: number;
  stageMessage: string;
  errorMessage: string | null;
  createdAt: string;
}

interface Step3Props {
  projectId: string;
  productionId: string;
  clientName: string;
  defaultVoiceId: string;
  speechRate?: number;
  defaultStyle: VisualStyle;
  allowedStyles: string[];
  defaultFormat?: OutputFormat;
  allowedFormats?: string[];
  isInternalProject?: boolean;
  avatarEnabled?: boolean;
  allowInternalCartoonAvatar?: boolean;
  allowHeygenRealistic?: boolean;
  defaultHeygenAvatarId?: string | null;
  autoDuckingDefault: boolean;
  isScriptApproved: boolean;
  canEdit: boolean;
  renderJobs: RenderJobItem[];
  onRefresh: () => Promise<void>;
  onGoToApproval: () => void;
}

/**
 * Painel de disparo e monitoramento da renderização de áudio, legendas e vídeo final.
 */
export function Step3VoiceRender({
  projectId,
  productionId,
  clientName,
  defaultVoiceId,
  speechRate = 1.0,
  defaultStyle,
  allowedStyles,
  defaultFormat = 'VIDEO',
  allowedFormats = ['VIDEO'],
  isInternalProject = false,
  avatarEnabled = false,
  allowInternalCartoonAvatar = false,
  allowHeygenRealistic = false,
  defaultHeygenAvatarId = null,
  autoDuckingDefault,
  isScriptApproved,
  canEdit,
  renderJobs,
  onRefresh,
  onGoToApproval,
}: Step3Props) {
  const { lang } = useLanguage();
  const [voiceId, setVoiceId] = useState(defaultVoiceId);
  const [visualStyle, setVisualStyle] = useState<VisualStyle>(defaultStyle);
  const [outputFormat, setOutputFormat] = useState<OutputFormat>(defaultFormat);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [renderVersion, setRenderVersion] = useState<RenderVersion>('VERSION_A_PPT_VOICE');
  const [avatarMode, setAvatarMode] = useState<AvatarMode>('NONE');
  const [avatarPlacement, setAvatarPlacement] = useState<AvatarPlacement>('INTRO_OUTRO_ONLY');
  const [lightPresenceMode, setLightPresenceMode] = useState<LightPresenceMode>('AUDIO_WAVE');
  const [heygenAvatarId, setHeygenAvatarId] = useState<string>(defaultHeygenAvatarId ?? '');
  const [autoDucking, setAutoDucking] = useState(autoDuckingDefault);
  const [busy, setBusy] = useState(false);
  const [previewingVoice, setPreviewingVoice] = useState(false);
  const [voiceProviderUsed, setVoiceProviderUsed] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sampleAudioRef = useRef<HTMLAudioElement | null>(null);

  // Acompanha automaticamente o progresso do job ativo via polling a cada 1,5s
  const latestJob = renderJobs[0] ?? null;
  const isJobRunning =
    latestJob &&
    ['QUEUED', 'GENERATING_AUDIO', 'RENDERING_VIDEO', 'MIXING_FFMPEG'].includes(latestJob.status);

  useEffect(() => {
    if (!isJobRunning) return;
    const timer = setInterval(() => {
      void onRefresh();
    }, 1500);
    return () => clearInterval(timer);
  }, [isJobRunning, onRefresh]);

  /** Solicita à API uma amostra rápida da voz selecionada na velocidade atual da produção. */
  async function handlePreviewVoice() {
    setPreviewingVoice(true);
    setError(null);
    if (sampleAudioRef.current) {
      sampleAudioRef.current.pause();
      sampleAudioRef.current = null;
    }
    try {
      const token = getStoredToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const samplePhrase =
        lang === 'en'
          ? `Olá. Esta é uma amostra da voz selecionada para ${clientName}, produzida pela Lagos Data Intelligence.`
          : `Olá! Esta é uma amostra da voz selecionada para ${clientName}, produzida pela Lagos Data Intelligence.`;

      const res = await fetch(`/api/projects/${projectId}/voice-preview`, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({ voiceId, text: samplePhrase, speed: speechRate }),
      });
      if (!res.ok) throw new Error('Falha ao gerar amostra de voz');
      const prov = res.headers.get('X-TTS-Provider');
      if (prov) setVoiceProviderUsed(prov);

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      sampleAudioRef.current = audio;
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao ouvir amostra');
    } finally {
      setPreviewingVoice(false);
    }
  }

  /** Enfileira um novo job de renderização com os parâmetros de voz, formato, estilo e avatar. */
  async function handleStartRender() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/projects/${projectId}/productions/${productionId}/render`, {
        method: 'POST',
        body: JSON.stringify({
          voiceId,
          visualStyle,
          outputFormat,
          aspectRatio,
          renderVersion: avatarMode === 'NONE' ? renderVersion : 'VERSION_B_PPT_AVATAR',
          autoDucking,
          speechRate,
          avatarMode,
          avatarPlacement,
          lightPresenceMode,
          heygenAvatarId:
            avatarMode === 'HEYGEN_REALISTIC' && heygenAvatarId.trim()
              ? heygenAvatarId.trim()
              : undefined,
        }),
      });
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : lang === 'en'
            ? 'Error queuing render'
            : 'Erro ao enfileirar renderização',
      );
    } finally {
      setBusy(false);
    }
  }

  // Filtra opções permitidas pela configuração do workspace e trava avatar cartoon apenas para uso interno
  const availableStyles = VISUAL_STYLES.filter((s) => allowedStyles.includes(s));
  const availableFormats = OUTPUT_FORMATS.filter((f) => allowedFormats.includes(f));
  const canUseCartoon = Boolean(avatarEnabled && isInternalProject && allowInternalCartoonAvatar);
  const canUseHeygen = Boolean(avatarEnabled && allowHeygenRealistic);

  return (
    <div className="space-y-6">
      {error && (
        <div className="bg-red-50 dark:bg-rose-950/50 border border-red-200 dark:border-rose-800 text-red-800 dark:text-rose-200 px-4 py-3 rounded-xl text-sm">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-6 shadow-sm space-y-5">
          <div>
            <h2 className="font-display font-bold text-lg text-slate-900 dark:text-[#F8FAFC]">
              {lang === 'en'
                ? 'Natural Voiceover, Format & Presenter'
                : 'Narração Natural, Formato & Apresentador'}
            </h2>
            <p className="text-sm text-slate-500 dark:text-[#94A3B8]">
              {lang === 'en'
                ? 'Select a Brazilian Portuguese voice, visual style, presenter option, and start rendering.'
                : 'Escolha a voz natural PT-BR, o estilo visual, o apresentador e envie para a fila de produção.'}
            </p>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#94A3B8]">
              {lang === 'en' ? 'Output Format' : 'Formato de Saída'}
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {availableFormats.map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setOutputFormat(fmt)}
                  className={`p-2 rounded-xl border text-center text-xs font-semibold transition-all ${
                    outputFormat === fmt
                      ? 'border-lagos-navy bg-indigo-50 dark:bg-sky-950 text-lagos-navy dark:text-sky-300 ring-2 ring-lagos-navy/20'
                      : 'border-slate-200 dark:border-[#2D3748] text-slate-700 dark:text-[#F8FAFC] hover:bg-slate-50 dark:hover:bg-[#1E293B]'
                  }`}
                >
                  {formatOutputFormat(fmt, lang)}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#94A3B8]">
                {lang === 'en' ? 'Presentation Style' : 'Composição Visual'}
              </label>
              <select
                value={renderVersion}
                onChange={(e) => {
                  const rv = e.target.value as RenderVersion;
                  setRenderVersion(rv);
                  if (rv === 'VERSION_A_PPT_VOICE') setAvatarMode('NONE');
                }}
                className="w-full rounded-xl border border-slate-200 dark:border-[#2D3748] px-3 py-2 text-xs bg-white dark:bg-[#090D16]"
              >
                {RENDER_VERSIONS.map((rv) => (
                  <option key={rv} value={rv}>
                    {rv === 'VERSION_A_PPT_VOICE'
                      ? lang === 'en'
                        ? 'Motion Graphics + Voiceover'
                        : 'Motion Graphics + Locução'
                      : lang === 'en'
                        ? 'Motion Graphics + Avatar'
                        : 'Motion Graphics + Avatar'}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#94A3B8]">
                {lang === 'en' ? 'Aspect Ratio' : 'Proporção / Resolução'}
              </label>
              <select
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
                className="w-full rounded-xl border border-slate-200 dark:border-[#2D3748] px-3 py-2 text-xs bg-white dark:bg-[#090D16]"
              >
                {ASPECT_RATIOS.map((ar) => (
                  <option key={ar} value={ar}>
                    {ar === '16:9'
                      ? '16:9 (1920×1080)'
                      : ar === '9:16'
                        ? '9:16 (1080×1920)'
                        : '1:1 (1080×1080)'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {avatarMode === 'NONE' && (
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#94A3B8]">
                {lang === 'en' ? 'Light Visual Presence' : 'Presença Visual Leve'}
              </label>
              <select
                value={lightPresenceMode}
                onChange={(e) => setLightPresenceMode(e.target.value as LightPresenceMode)}
                className="w-full rounded-xl border border-slate-200 dark:border-[#2D3748] px-3 py-2 text-xs bg-white dark:bg-[#090D16]"
              >
                {LIGHT_PRESENCE_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m === 'AUDIO_WAVE'
                      ? lang === 'en'
                        ? 'Animated Audio Wave'
                        : 'Onda de Áudio Animada'
                      : m === 'PULSING_LOGO'
                        ? lang === 'en'
                          ? 'Pulsing Lagos Logo'
                          : 'Logo Lagos Pulsando'
                        : lang === 'en'
                          ? 'Disabled'
                          : 'Desativado'}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#94A3B8]">
              {lang === 'en' ? 'Visual Style' : 'Estilo Visual'}
            </label>
            <div className="grid grid-cols-3 gap-2.5">
              {availableStyles.map((style) => (
                <button
                  key={style}
                  type="button"
                  onClick={() => setVisualStyle(style)}
                  className={`p-3 rounded-xl border text-left text-xs font-semibold transition-all ${
                    visualStyle === style
                      ? 'border-lagos-navy bg-indigo-50 dark:bg-sky-950 text-lagos-navy dark:text-sky-300 ring-2 ring-lagos-navy/20'
                      : 'border-slate-200 dark:border-[#2D3748] text-slate-700 dark:text-[#F8FAFC] hover:bg-slate-50 dark:hover:bg-[#1E293B]'
                  }`}
                >
                  {formatVisualStyle(style, lang)}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#94A3B8]">
                {lang === 'en'
                  ? 'Natural Voice · Brazilian Portuguese'
                  : 'Voz Natural · Português do Brasil'}
              </label>
              {voiceProviderUsed && (
                <span className="text-[11px] font-semibold text-lagos-cyan">
                  {voiceProviderUsed === 'elevenlabs'
                    ? 'ElevenLabs Studio'
                    : voiceProviderUsed === 'edge-neural-ptbr'
                      ? 'Neural PT-BR'
                      : 'Áudio PT-BR'}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <select
                value={voiceId}
                onChange={(e) => setVoiceId(e.target.value)}
                className="flex-1 rounded-xl border border-slate-200 dark:border-[#2D3748] px-3 py-2.5 text-sm bg-white dark:bg-[#090D16]"
              >
                {ELEVENLABS_PTBR_VOICES.map((v) => (
                  <option key={v.voiceId} value={v.voiceId}>
                    {lang === 'en'
                      ? `${v.labelEn} · ${v.toneEn}`
                      : `${v.label} · ${v.tone}`}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={previewingVoice}
                onClick={handlePreviewVoice}
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#2D3748] bg-white dark:bg-[#1E293B] hover:bg-slate-50 text-sm font-semibold text-lagos-navy dark:text-lagos-cyan flex items-center gap-1.5 shrink-0"
              >
                <Play className="w-4 h-4" />
                {previewingVoice
                  ? '...'
                  : lang === 'en'
                    ? 'Listen Sample'
                    : 'Ouvir amostra'}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between p-4 rounded-xl bg-slate-50 dark:bg-[#1E293B] border border-slate-200 dark:border-[#2D3748]">
            <div className="flex items-center gap-3">
              <Volume2 className="w-5 h-5 text-lagos-navy dark:text-lagos-cyan shrink-0" />
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-[#F8FAFC]">
                  {lang === 'en'
                    ? 'Background soundtrack with auto-ducking & captions'
                    : 'Trilha corporativa com auto-ducking e legendas'}
                </div>
                <div className="text-xs text-slate-500 dark:text-[#94A3B8]">
                  {lang === 'en'
                    ? 'Lowers background music automatically while voiceover speaks'
                    : 'Reduz suavemente a trilha durante a locução e gera legendas sincronizadas'}
                </div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={autoDucking}
              onChange={(e) => setAutoDucking(e.target.checked)}
              className="w-4 h-4 accent-lagos-navy"
            />
          </div>

          {/* Apresentador / Avatar — 3 Cards Selecionáveis */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-[#F8FAFC]">
                <UserSquare2 className="w-4 h-4 text-lagos-cyan" />
                {lang === 'en' ? 'Presenter / Avatar' : 'Apresentador / Avatar'}
              </div>
              {avatarMode !== 'NONE' && (
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-cyan-100 text-cyan-900">
                  Safe Zone · {lang === 'en' ? 'Right Third' : 'Terço Direito'}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {/* Card 1: Sem Avatar */}
              <button
                type="button"
                onClick={() => {
                  setAvatarMode('NONE');
                  setRenderVersion('VERSION_A_PPT_VOICE');
                }}
                className={`p-3.5 rounded-xl border text-left space-y-1.5 transition-all ${
                  avatarMode === 'NONE'
                    ? 'border-lagos-navy dark:border-lagos-cyan bg-indigo-50 dark:bg-sky-950/60 ring-2 ring-lagos-cyan/25'
                    : 'border-slate-200 dark:border-[#2D3748] bg-slate-50 dark:bg-[#1E293B]'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-lagos-navy dark:text-lagos-cyan">
                  <MonitorPlay className="w-4 h-4" />
                  {lang === 'en' ? 'No Avatar' : 'Sem Avatar'}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-[#94A3B8] leading-snug">
                  {lang === 'en'
                    ? 'Motion Graphics & Charts only (executive default).'
                    : 'Apenas Motion Graphics & Gráficos (padrão executivo).'}
                </p>
              </button>

              {/* Card 2: Avatar Realista (HeyGen) */}
              <button
                type="button"
                disabled={!canUseHeygen}
                onClick={() => {
                  if (!canUseHeygen) return;
                  setAvatarMode('HEYGEN_REALISTIC');
                  setRenderVersion('VERSION_B_PPT_AVATAR');
                }}
                className={`p-3.5 rounded-xl border text-left space-y-1.5 transition-all ${
                  !canUseHeygen
                    ? 'opacity-50 cursor-not-allowed border-slate-200 dark:border-[#2D3748] bg-slate-50 dark:bg-[#1E293B]'
                    : avatarMode === 'HEYGEN_REALISTIC'
                      ? 'border-lagos-navy dark:border-lagos-cyan bg-indigo-50 dark:bg-sky-950/60 ring-2 ring-lagos-cyan/25'
                      : 'border-slate-200 dark:border-[#2D3748] bg-slate-50 dark:bg-[#1E293B]'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-[#F8FAFC]">
                  <UserCheck className="w-4 h-4 text-emerald-500" />
                  {lang === 'en' ? 'Realistic Avatar (HeyGen)' : 'Avatar Realista (HeyGen)'}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-[#94A3B8] leading-snug">
                  {canUseHeygen
                    ? lang === 'en'
                      ? 'Human presenter synced to narration.'
                      : 'Apresentador humano realista sincronizado com a narração.'
                    : lang === 'en'
                      ? 'Enable in client settings to use.'
                      : 'Habilite nas configurações do cliente para utilizar.'}
                </p>
              </button>

              {/* Card 3: Avatar Ilustrado / Cartoon (Uso Interno Lagos) */}
              <button
                type="button"
                disabled={!canUseCartoon}
                onClick={() => {
                  if (!canUseCartoon) return;
                  setAvatarMode('CARTOON_ANIME');
                  setRenderVersion('VERSION_B_PPT_AVATAR');
                }}
                className={`p-3.5 rounded-xl border text-left space-y-1.5 transition-all ${
                  !canUseCartoon
                    ? 'opacity-50 cursor-not-allowed border-slate-200 dark:border-[#2D3748] bg-slate-50 dark:bg-[#1E293B]'
                    : avatarMode === 'CARTOON_ANIME'
                      ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 ring-2 ring-amber-400/30'
                      : 'border-slate-200 dark:border-[#2D3748] bg-slate-50 dark:bg-[#1E293B]'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-[#F8FAFC]">
                  <Sparkles className="w-4 h-4 text-amber-500" />
                  {lang === 'en' ? 'Cartoon Avatar (Internal)' : 'Avatar Ilustrado / Cartoon'}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-[#94A3B8] leading-snug">
                  {isInternalProject
                    ? lang === 'en'
                      ? 'Exclusive for Lagos internal productions.'
                      : 'Uso interno Lagos (bloqueado para pastas de clientes).'
                    : lang === 'en'
                      ? 'Restricted to internal Lagos productions only.'
                      : 'Exclusivo para produções internas da Lagos.'}
                </p>
              </button>
            </div>

            {avatarMode === 'HEYGEN_REALISTIC' && (
              <input
                value={heygenAvatarId}
                onChange={(e) => setHeygenAvatarId(e.target.value)}
                placeholder="ID do Avatar HeyGen (ex: Cassio_PTBR_Studio)"
                className="w-full rounded-xl border border-slate-200 dark:border-[#2D3748] px-3 py-2 text-xs bg-white dark:bg-[#090D16]"
              />
            )}

            {avatarMode !== 'NONE' && (
              <select
                value={avatarPlacement}
                onChange={(e) => setAvatarPlacement(e.target.value as AvatarPlacement)}
                className="w-full rounded-xl border border-slate-200 dark:border-[#2D3748] px-3 py-2 text-xs bg-white dark:bg-[#090D16]"
              >
                {AVATAR_PLACEMENTS.map((ap) => (
                  <option key={ap} value={ap}>
                    {ap === 'INTRO_OUTRO_ONLY'
                      ? lang === 'en'
                        ? 'Presenter in Intro & Closing only (Recommended)'
                        : 'Apresentador só na Abertura e Encerramento (Recomendado)'
                      : lang === 'en'
                        ? 'Presenter in Full Video'
                        : 'Apresentador no Vídeo Completo'}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="p-3.5 rounded-xl bg-indigo-50 dark:bg-sky-950/40 border border-indigo-200 dark:border-sky-800 text-xs text-lagos-navy dark:text-sky-200 flex items-center gap-2">
            <Lock className="w-4 h-4 shrink-0" />
            <span>
              {lang === 'en'
                ? `Mandatory ${clientName} + Lagos co-branding applied across every scene · Narration speed: ${speechRate.toFixed(2)}x.`
                : `Identidade visual ${clientName} + Lagos aplicada em todas as cenas · Velocidade aplicada: ${speechRate.toFixed(2)}x.`}
            </span>
          </div>

          <button
            type="button"
            disabled={!canEdit || busy || !isScriptApproved || Boolean(isJobRunning)}
            onClick={handleStartRender}
            className="w-full py-3 px-4 rounded-xl bg-lagos-rose hover:bg-rose-700 text-white text-sm font-bold disabled:opacity-45 flex items-center justify-center gap-2 transition-colors"
          >
            {isJobRunning ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {lang === 'en' ? 'Rendering in queue...' : 'Renderizando na fila...'}
              </>
            ) : (
              <>
                <Film className="w-4 h-4" />
                {isScriptApproved
                  ? lang === 'en'
                    ? `Render ${formatOutputFormat(outputFormat, lang)} →`
                    : `Renderizar ${formatOutputFormat(outputFormat, lang)} na Fila →`
                  : lang === 'en'
                    ? 'Approve the script above before rendering'
                    : 'Aprove o roteiro acima antes de renderizar'}
              </>
            )}
          </button>
        </div>

        {/* Fila de Renderização */}
        <div className="lg:col-span-5 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-6 shadow-sm space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-bold text-lg text-slate-900 dark:text-[#F8FAFC]">
              {lang === 'en' ? 'Production Queue' : 'Fila de Produção'}
            </h3>
            <span className="text-xs font-medium text-slate-500 dark:text-[#94A3B8]">
              Full HD · MP4
            </span>
          </div>

          {!latestJob ? (
            <div className="p-6 rounded-xl bg-slate-50 dark:bg-[#1E293B] border border-slate-200 dark:border-[#2D3748] text-sm text-slate-500 dark:text-[#94A3B8]">
              {lang === 'en'
                ? 'No render job started for this production yet.'
                : 'Nenhuma renderização solicitada para esta produção ainda.'}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="p-5 rounded-xl border border-slate-200 dark:border-[#2D3748] bg-slate-50 dark:bg-[#1E293B] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-lagos-navy dark:text-lagos-cyan">
                    {formatStatus(latestJob.status, lang)}
                  </span>
                  <span className="text-sm font-bold text-slate-900 dark:text-[#F8FAFC]">
                    {latestJob.progress}%
                  </span>
                </div>
                <div className="w-full h-3 rounded-full bg-slate-200 dark:bg-[#090D16] overflow-hidden">
                  <div
                    className={`h-full transition-all duration-500 ${
                      latestJob.status === 'FAILED'
                        ? 'bg-red-600'
                        : latestJob.status === 'COMPLETED'
                          ? 'bg-emerald-600'
                          : 'bg-lagos-navy'
                    }`}
                    style={{ width: `${latestJob.progress}%` }}
                  />
                </div>
                <p className="text-xs text-slate-600 dark:text-[#94A3B8]">{latestJob.stageMessage}</p>
                {latestJob.errorMessage && (
                  <p className="text-xs text-red-700 dark:text-rose-300 font-medium">
                    {latestJob.errorMessage}
                  </p>
                )}
              </div>

              {latestJob.status === 'COMPLETED' && (
                <button
                  type="button"
                  onClick={onGoToApproval}
                  className="w-full py-2.5 px-4 rounded-xl bg-lagos-navy hover:bg-lagos-deep text-white text-sm font-semibold flex items-center justify-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 text-lagos-cyan" />
                  {lang === 'en'
                    ? 'Go to Preview & Approval →'
                    : 'Ir para Pré-visualização & Aprovação →'}
                </button>
              )}

              {renderJobs.length > 1 && (
                <div className="border-t border-slate-200 dark:border-[#2D3748] pt-3 space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#94A3B8]">
                    {lang === 'en'
                      ? `Render History (${renderJobs.length})`
                      : `Histórico de Renderizações (${renderJobs.length})`}
                  </div>
                  {renderJobs.slice(0, 5).map((job) => (
                    <div
                      key={job.id}
                      className="flex items-center justify-between text-xs bg-slate-50 dark:bg-[#1E293B] border border-slate-200 dark:border-[#2D3748] px-3 py-1.5 rounded-lg"
                    >
                      <span className="text-slate-700 dark:text-[#F8FAFC]">
                        <strong>{formatOutputFormat(job.outputFormat, lang)}</strong> ·{' '}
                        {formatVisualStyle(job.visualStyle, lang)}
                      </span>
                      <span className="font-semibold text-lagos-navy dark:text-lagos-cyan">
                        {formatStatus(job.status, lang)} ({job.progress}%)
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
