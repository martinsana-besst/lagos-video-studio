'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Film, Loader2, Lock, Play, UserSquare2, Volume2 } from 'lucide-react';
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

export function Step3VoiceRender({
  projectId,
  productionId,
  clientName,
  defaultVoiceId,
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
  const [error, setError] = useState<string | null>(null);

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

  async function handlePreviewVoice() {
    setPreviewingVoice(true);
    setError(null);
    try {
      const token = getStoredToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch(`/api/projects/${projectId}/voice-preview`, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({ voiceId }),
      });
      if (!res.ok) throw new Error('Falha ao gerar prévia de voz');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      await audio.play();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao ouvir prévia');
    } finally {
      setPreviewingVoice(false);
    }
  }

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
          renderVersion,
          autoDucking,
          avatarMode,
          avatarPlacement,
          lightPresenceMode,
          heygenAvatarId: avatarMode === 'HEYGEN_REALISTIC' && heygenAvatarId.trim() ? heygenAvatarId.trim() : undefined,
        }),
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao enfileirar renderização');
    } finally {
      setBusy(false);
    }
  }

  const availableStyles = VISUAL_STYLES.filter((s) => allowedStyles.includes(s));
  const availableFormats = OUTPUT_FORMATS.filter((f) => allowedFormats.includes(f));
  const canUseCartoon = Boolean(avatarEnabled && isInternalProject && allowInternalCartoonAvatar);
  const canUseHeygen = Boolean(avatarEnabled && allowHeygenRealistic);

  return (
    <div className="space-y-6">
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-xl text-sm">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-5">
          <div>
            <h2 className="font-display font-bold text-lg text-slate-900">
              Narração ElevenLabs &amp; Estilo Visual
            </h2>
            <p className="text-sm text-slate-500">
              Defina a voz PT-BR, o estilo visual permitido no projeto e envie para a fila de renderização.
            </p>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Formato de Saída (RF-F01 / RF-F03)
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {availableFormats.map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setOutputFormat(fmt)}
                  className={`p-2 rounded-xl border text-center text-xs font-semibold transition-all ${
                    outputFormat === fmt
                      ? 'border-lagos-navy bg-indigo-50 text-lagos-navy ring-2 ring-lagos-navy/20'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Versão (RF-05 / RF-06)
              </label>
              <select
                value={renderVersion}
                onChange={(e) => {
                  const rv = e.target.value as RenderVersion;
                  setRenderVersion(rv);
                  if (rv === 'VERSION_A_PPT_VOICE') setAvatarMode('NONE');
                }}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
              >
                {RENDER_VERSIONS.map((rv) => (
                  <option key={rv} value={rv}>
                    {rv === 'VERSION_A_PPT_VOICE'
                      ? 'Versão A · PPT Animado + Locução'
                      : 'Versão B · PPT Animado + Avatar'}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Proporção / Resolução (RF-E02)
              </label>
              <select
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
              >
                {ASPECT_RATIOS.map((ar) => (
                  <option key={ar} value={ar}>
                    {ar === '16:9' ? '16:9 (1920×1080)' : ar === '9:16' ? '9:16 (1080×1920)' : '1:1 (1080×1080)'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {renderVersion === 'VERSION_A_PPT_VOICE' && (
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Presença Visual Leve (Safe Zone)
              </label>
              <select
                value={lightPresenceMode}
                onChange={(e) => setLightPresenceMode(e.target.value as LightPresenceMode)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
              >
                {LIGHT_PRESENCE_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m === 'AUDIO_WAVE'
                      ? 'Onda de Áudio Animada (conforme a fala)'
                      : m === 'PULSING_LOGO'
                        ? 'Logo Lagos Pulsando'
                        : 'Desativado'}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Estilo Visual (RF-F02)
            </label>
            <div className="grid grid-cols-3 gap-2.5">
              {availableStyles.map((style) => (
                <button
                  key={style}
                  type="button"
                  onClick={() => setVisualStyle(style)}
                  className={`p-3 rounded-xl border text-left text-xs font-semibold transition-all ${
                    visualStyle === style
                      ? 'border-lagos-navy bg-indigo-50 text-lagos-navy ring-2 ring-lagos-navy/20'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {style}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Voz ElevenLabs · Português Brasileiro (RF-P03)
            </label>
            <div className="flex items-center gap-2">
              <select
                value={voiceId}
                onChange={(e) => setVoiceId(e.target.value)}
                className="flex-1 rounded-xl border border-slate-200 px-3 py-2.5 text-sm bg-white"
              >
                {ELEVENLABS_PTBR_VOICES.map((v) => (
                  <option key={v.voiceId} value={v.voiceId}>
                    {v.label} ({v.accent} · {v.tone})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={previewingVoice}
                onClick={handlePreviewVoice}
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-sm font-semibold text-lagos-navy flex items-center gap-1.5"
              >
                <Play className="w-4 h-4" />
                Ouvir
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="flex items-center gap-3">
              <Volume2 className="w-5 h-5 text-lagos-navy" />
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  Trilha com auto-ducking &amp; legendas sincronizadas
                </div>
                <div className="text-xs text-slate-500">
                  Atenua a trilha durante a locução e sincroniza legendas PT-BR (RF-P04)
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

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <UserSquare2 className="w-4 h-4 text-lagos-navy" />
                Apresentador / Avatar (RF-P06)
              </div>
              {avatarMode !== 'NONE' && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-cyan-100 text-cyan-900">
                  Safe Zone · Terço Direito
                </span>
              )}
            </div>
            {!avatarEnabled ? (
              <p className="text-xs text-slate-500">
                Avatar desativado nas configurações deste projeto (RF-P06).
              </p>
            ) : (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setAvatarMode('NONE')}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold ${
                      avatarMode === 'NONE'
                        ? 'border-lagos-navy bg-indigo-50 text-lagos-navy'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    Sem avatar (Motion)
                  </button>
                  {canUseCartoon && (
                    <button
                      type="button"
                      onClick={() => setAvatarMode('CARTOON_ANIME')}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-semibold ${
                        avatarMode === 'CARTOON_ANIME'
                          ? 'border-amber-500 bg-amber-50 text-amber-900'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      Cartoon/Anime (Só interno · RF-P06a)
                    </button>
                  )}
                  {canUseHeygen && (
                    <button
                      type="button"
                      onClick={() => setAvatarMode('HEYGEN_REALISTIC')}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-semibold ${
                        avatarMode === 'HEYGEN_REALISTIC'
                          ? 'border-lagos-navy bg-indigo-50 text-lagos-navy'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      Avatar Realista HeyGen (RF-P06b)
                    </button>
                  )}
                </div>
                {avatarMode === 'HEYGEN_REALISTIC' && (
                  <input
                    value={heygenAvatarId}
                    onChange={(e) => setHeygenAvatarId(e.target.value)}
                    placeholder="ID do Avatar HeyGen (ex: Cassio_PTBR_Studio)"
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs bg-white"
                  />
                )}
                {avatarMode !== 'NONE' && (
                  <select
                    value={avatarPlacement}
                    onChange={(e) => setAvatarPlacement(e.target.value as AvatarPlacement)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs bg-white"
                  >
                    {AVATAR_PLACEMENTS.map((ap) => (
                      <option key={ap} value={ap}>
                        {ap === 'INTRO_OUTRO_ONLY'
                          ? 'Avatar só na Abertura e Fechamento (Recomendado)'
                          : 'Avatar no Vídeo Completo'}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>

          <div className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-100 text-xs text-lagos-navy flex items-center gap-2">
            <Lock className="w-4 h-4 shrink-0" />
            <span>
              Co-branding <strong>{clientName} + Lagos</strong> obrigatório em 100% dos frames (RF-P08). Avatar cartoon bloqueado para clientes (RF-P06a).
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
                Renderizando na fila...
              </>
            ) : (
              <>
                <Film className="w-4 h-4" />
                {isScriptApproved
                  ? `Renderizar ${outputFormat} na Fila →`
                  : 'Aprove o roteiro na Etapa 2 antes de renderizar'}
              </>
            )}
          </button>
        </div>

        {/* Fila de Renderização (RF-P07) */}
        <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-bold text-lg text-slate-900">
              Fila de Produção (RF-P07)
            </h3>
            <span className="text-xs font-medium text-slate-500">
              Remotion 1920×1080 + FFmpeg
            </span>
          </div>

          {!latestJob ? (
            <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-500">
              Nenhuma renderização solicitada para esta produção ainda.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="p-5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-lagos-navy">
                    Status: {latestJob.status}
                  </span>
                  <span className="text-sm font-bold text-slate-900">{latestJob.progress}%</span>
                </div>
                <div className="w-full h-3 rounded-full bg-slate-200 overflow-hidden">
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
                <p className="text-xs text-slate-600">{latestJob.stageMessage}</p>
                {latestJob.errorMessage && (
                  <p className="text-xs text-red-700 font-medium">{latestJob.errorMessage}</p>
                )}
              </div>

              {latestJob.status === 'COMPLETED' && (
                <button
                  type="button"
                  onClick={onGoToApproval}
                  className="w-full py-2.5 px-4 rounded-xl bg-lagos-navy hover:bg-lagos-deep text-white text-sm font-semibold flex items-center justify-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 text-lagos-cyan" />
                  Ir para Player, Aprovação Final e Exportação →
                </button>
              )}

              {renderJobs.length > 1 && (
                <div className="border-t border-slate-100 pt-3 space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Histórico de Jobs da Fila ({renderJobs.length})
                  </div>
                  {renderJobs.slice(0, 5).map((job) => (
                    <div
                      key={job.id}
                      className="flex items-center justify-between text-xs bg-slate-50 border border-slate-100 px-3 py-1.5 rounded-lg"
                    >
                      <span>
                        <strong>{job.outputFormat ?? 'VIDEO'}</strong> · {job.visualStyle} · Avatar{' '}
                        {job.avatarMode ?? 'NONE'}
                      </span>
                      <span className="font-semibold text-lagos-navy">
                        {job.status} ({job.progress}%)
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
