'use client';
/**
 * Painel de gerenciamento da Série Modular de 5 vídeos executivos.
 * Permite aprovar os 5 roteiros em conjunto, configurar Versão A/B e proporção,
 * disparar renderização em lote com polling de progresso e registrar aprovação final em lote.
 */

import { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  CheckCircle2,
  Film,
  Layers,
  Loader2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  ASPECT_RATIOS,
  AVATAR_PLACEMENTS,
  ELEVENLABS_PTBR_VOICES,
  LIGHT_PRESENCE_MODES,
  RENDER_VERSIONS,
  VISUAL_STYLES,
  type AspectRatio,
  type AvatarMode,
  type AvatarPlacement,
  type LightPresenceMode,
  type RenderVersion,
  type ScriptScene,
  type VisualStyle,
} from '@lagos/shared';
import { apiFetch, ApiError, withAuthQuery } from '@/lib/api';
import { SecurityFooter, TopNavbar, type CurrentUser } from '@/components/TopNavbar';
import { useLanguage } from '@/components/LanguageProvider';
import { formatSceneType, formatStatus } from '@/lib/i18n';

interface SeriesVideoItem {
  production: {
    id: string;
    title: string;
    seriesSlot: number | null;
    seriesSectionKey: string | null;
    status: string;
    referencePeriod: string;
  };
  currentScript: {
    id: string;
    versionNumber: number;
    approvalStatus: string;
    totalDurationSec: number;
    scenesJson: ScriptScene[];
  } | null;
  latestRenderJob: {
    id: string;
    status: string;
    progress: number;
    stageMessage: string;
    resolution: string;
    aspectRatio?: string;
    renderVersion?: string;
  } | null;
}

interface SeriesDetailPayload {
  project: { id: string; name: string; clientName: string; isInternal: boolean };
  config: {
    defaultStyle: VisualStyle;
    allowedStyles: string[];
    defaultAspectRatio: AspectRatio;
    avatarEnabled: boolean;
    allowInternalCartoonAvatar: boolean;
    allowHeygenRealistic: boolean;
    heygenAvatarId: string | null;
    voiceConfigJson: { voiceId: string; autoDucking: boolean };
  };
  seriesGroupId: string;
  videos: SeriesVideoItem[];
}

/**
 * Tela dedicada ao acompanhamento e aprovação conjunta de um pacote modular de 5 vídeos.
 */
export default function SeriesPackagePage({
  params,
}: {
  params: Promise<{ projectId: string; seriesGroupId: string }>;
}) {
  const { projectId, seriesGroupId } = use(params);
  const router = useRouter();
  const { lang } = useLanguage();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [data, setData] = useState<SeriesDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [renderVersion, setRenderVersion] = useState<RenderVersion>('VERSION_A_PPT_VOICE');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [visualStyle, setVisualStyle] = useState<VisualStyle>('INSTITUCIONAL');
  const [voiceId, setVoiceId] = useState(ELEVENLABS_PTBR_VOICES[0].voiceId);
  const [avatarMode, setAvatarMode] = useState<AvatarMode>('NONE');
  const [avatarPlacement, setAvatarPlacement] = useState<AvatarPlacement>('INTRO_OUTRO_ONLY');
  const [lightPresenceMode, setLightPresenceMode] = useState<LightPresenceMode>('AUDIO_WAVE');
  const [autoDucking, setAutoDucking] = useState(true);

  const [audioReviewed, setAudioReviewed] = useState(false);
  const [dataVerified, setDataVerified] = useState(false);
  const [brandVerified, setBrandVerified] = useState(false);

  /** Carrega detalhes do pacote de 5 vídeos e sincroniza preferências iniciais de renderização. */
  const load = useCallback(async () => {
    try {
      const [me, detail] = await Promise.all([
        apiFetch<{ user: CurrentUser }>('/api/auth/me'),
        apiFetch<SeriesDetailPayload>(`/api/projects/${projectId}/series/${seriesGroupId}`),
      ]);
      setUser(me.user);
      setData(detail);
      if (detail.config?.defaultStyle) setVisualStyle(detail.config.defaultStyle);
      if (detail.config?.defaultAspectRatio) setAspectRatio(detail.config.defaultAspectRatio);
      if (detail.config?.voiceConfigJson?.voiceId) setVoiceId(detail.config.voiceConfigJson.voiceId);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.push('/login');
        return;
      }
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar pacote da série');
    } finally {
      setLoading(false);
    }
  }, [projectId, seriesGroupId, router]);

  useEffect(() => {
    void load();
  }, [load]);

  // Detecta se algum vídeo do pacote está em fila ou renderizando para manter polling ativo
  const anyRendering = Boolean(
    data?.videos.some(
      (v) =>
        v.latestRenderJob &&
        ['QUEUED', 'GENERATING_AUDIO', 'RENDERING_VIDEO', 'MIXING_FFMPEG'].includes(
          v.latestRenderJob.status,
        ),
    ),
  );

  // Atualiza o progresso dos 5 vídeos a cada 2s enquanto houver processamento ativo
  useEffect(() => {
    if (!anyRendering) return;
    const timer = setInterval(() => void load(), 2000);
    return () => clearInterval(timer);
  }, [anyRendering, load]);

  /** Aprova simultaneamente os 5 roteiros da série para liberar a renderização em lote. */
  async function handleApproveAllScripts() {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      await apiFetch(`/api/projects/${projectId}/series/${seriesGroupId}/approve-all-scripts`, {
        method: 'POST',
      });
      setMsg(lang === 'en' ? 'All 5 scripts in this series were approved for rendering.' : 'Todos os 5 roteiros do pacote foram aprovados para renderização.');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao aprovar roteiros');
    } finally {
      setBusy(false);
    }
  }

  /** Enfileira a renderização dos 5 vídeos compartilhando voz, estilo, proporção e versão A/B. */
  async function handleRenderAll() {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      await apiFetch(`/api/projects/${projectId}/series/${seriesGroupId}/render-all`, {
        method: 'POST',
        body: JSON.stringify({
          voiceId,
          visualStyle,
          outputFormat: 'VIDEO',
          aspectRatio,
          renderVersion,
          avatarMode: renderVersion === 'VERSION_B_PPT_AVATAR' ? avatarMode : 'NONE',
          avatarPlacement,
          lightPresenceMode,
          autoDucking,
        }),
      });
      setMsg(lang === 'en' ? '5-video series queued for rendering.' : 'Pacote de 5 vídeos enviado para a fila de renderização.');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao enfileirar renderização em lote');
    } finally {
      setBusy(false);
    }
  }

  /** Registra a aprovação humana final em lote após a conferência dos 5 vídeos renderizados. */
  async function handleBatchFinalApprove() {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      await apiFetch(`/api/projects/${projectId}/series/${seriesGroupId}/approve-batch`, {
        method: 'POST',
        body: JSON.stringify({
          checklist: {
            audioReviewed: true,
            dataVerified: true,
            brandVerified: true,
          },
        }),
      });
      setMsg(lang === 'en' ? 'Batch final approval completed for all 5 videos in the series!' : 'Aprovação final em lote concluída para os 5 vídeos da série!');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro na aprovação final em lote');
    } finally {
      setBusy(false);
    }
  }

  if (loading || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">
        Carregando pacote modular de 5 vídeos...
      </div>
    );
  }

  const allScriptsApproved = data.videos.every((v) => v.currentScript?.approvalStatus === 'APPROVED');
  const allRendered = data.videos.every((v) => v.latestRenderJob?.status === 'COMPLETED');
  const allFinalApproved = data.videos.every(
    (v) => v.production.status === 'FINAL_APPROVED' || v.production.status === 'EXPORTED',
  );

  return (
    <div className="min-h-screen flex flex-col bg-lagos-surface">
      <TopNavbar user={user} activeTab="producoes" />

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <Link
              href={`/projetos/${projectId}`}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-lagos-navy"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Voltar ao contexto {data.project.name}
            </Link>
            <h1 className="font-display text-3xl font-bold text-lagos-navy dark:text-[#F8FAFC] flex items-center gap-2.5">
              <Layers className="w-7 h-7 text-lagos-cyan" />
              {lang === 'en' ? `Modular Series · ${data.videos.length} Executive Videos` : `Série Modular · ${data.videos.length} Vídeos Executivos`}
            </h1>
            <p className="text-sm text-slate-500">
              Mesma base validada dividida em 1 vídeo de Resumo Geral + 4 vídeos temáticos de aprofundamento.
            </p>
          </div>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-xl text-sm">
            {error}
          </div>
        )}
        {msg && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-3 rounded-xl text-sm">
            {msg}
          </div>
        )}

        {/* Controles do Pacote: Aprovação dos 5 Roteiros + Versão A/B + Render em Lote */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display font-bold text-lg text-slate-900 dark:text-[#F8FAFC]">
                {lang === 'en' ? 'Series Render Settings' : 'Configuração de Renderização do Pacote'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#94A3B8]">
                {lang === 'en'
                  ? 'Choose Version A (Animated Slides + Voice) or Version B (+ Avatar), aspect ratio, and visual style.'
                  : 'Escolha entre Versão A (PPT Animado + Locução + Presença Leve) ou Versão B (+ Avatar), proporção e estilo.'}
              </p>
            </div>
            {!allScriptsApproved && (
              <button
                type="button"
                disabled={busy}
                onClick={handleApproveAllScripts}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                {lang === 'en' ? 'Approve All 5 Scripts' : 'Aprovar Todos os 5 Roteiros'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Versão de Renderização
              </label>
              <select
                value={renderVersion}
                onChange={(e) => {
                  const v = e.target.value as RenderVersion;
                  setRenderVersion(v);
                  if (v === 'VERSION_A_PPT_VOICE') {
                    setAvatarMode('NONE');
                  } else if (data.config.allowHeygenRealistic) {
                    setAvatarMode('HEYGEN_REALISTIC');
                  } else if (data.project.isInternal && data.config.allowInternalCartoonAvatar) {
                    setAvatarMode('CARTOON_ANIME');
                  }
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

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {lang === 'en' ? 'Aspect Ratio / Resolution' : 'Proporção / Resolução'}
              </label>
              <select
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
              >
                {ASPECT_RATIOS.map((ar) => (
                  <option key={ar} value={ar}>
                    {ar === '16:9' ? '16:9 · Full HD (1920×1080)' : ar === '9:16' ? '9:16 · Vertical (1080×1920)' : '1:1 · Quadrado (1080×1080)'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Estilo Visual
              </label>
              <select
                value={visualStyle}
                onChange={(e) => setVisualStyle(e.target.value as VisualStyle)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
              >
                {VISUAL_STYLES.filter((s) => data.config.allowedStyles.includes(s)).map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Voz PT-BR (Dicionário NSS/SoV/p.p.)
              </label>
              <select
                value={voiceId}
                onChange={(e) => setVoiceId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
              >
                {ELEVENLABS_PTBR_VOICES.map((v) => (
                  <option key={v.voiceId} value={v.voiceId}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Presença Visual Leve (Versão A)
              </label>
              <select
                value={lightPresenceMode}
                onChange={(e) => setLightPresenceMode(e.target.value as LightPresenceMode)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
              >
                {LIGHT_PRESENCE_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m === 'AUDIO_WAVE'
                      ? 'Onda de Áudio Animada (Safe Zone)'
                      : m === 'PULSING_LOGO'
                        ? 'Logo Pulsando com a Fala'
                        : 'Sem indicador na Safe Zone'}
                  </option>
                ))}
              </select>
            </div>

            {renderVersion === 'VERSION_B_PPT_AVATAR' && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Posicionamento do Avatar (Versão B)
                </label>
                <select
                  value={avatarPlacement}
                  onChange={(e) => setAvatarPlacement(e.target.value as AvatarPlacement)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
                >
                  {AVATAR_PLACEMENTS.map((ap) => (
                    <option key={ap} value={ap}>
                      {ap === 'INTRO_OUTRO_ONLY'
                        ? 'Só Abertura e Fechamento (Recomendado)'
                        : 'Vídeo Completo (Safe Zone Direita)'}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex items-end justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 pb-2">
                <input
                  type="checkbox"
                  checked={autoDucking}
                  onChange={(e) => setAutoDucking(e.target.checked)}
                />
                Trilha corporativa + Auto-ducking
              </label>

              <button
                type="button"
                disabled={busy || !allScriptsApproved || anyRendering}
                onClick={handleRenderAll}
                className="px-5 py-2.5 rounded-xl bg-lagos-magenta hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-45 inline-flex items-center gap-2"
              >
                {anyRendering ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Film className="w-4 h-4" />
                )}
                Renderizar Pacote (5 Vídeos)
              </button>
            </div>
          </div>
        </div>

        {/* Lista dos 5 Vídeos Modulares */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {data.videos.map((v) => (
            <div
              key={v.production.id}
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-lagos-cyan">
                    Slot {v.production.seriesSlot ?? '-'} · {v.production.seriesSectionKey}
                  </div>
                  <h3 className="font-display font-bold text-base text-lagos-navy">
                    {v.production.title}
                  </h3>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Roteiro v{v.currentScript?.versionNumber ?? 1} ({v.currentScript?.scenesJson.length ?? 0} cenas · {v.currentScript?.totalDurationSec ?? 0}s)
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-[#1E293B] text-lagos-navy dark:text-[#38BDF8]">
                    {formatStatus(v.production.status, lang)}
                  </span>
                  <Link
                    href={`/projetos/${projectId}/producoes/${v.production.id}`}
                    className="text-xs font-bold text-lagos-navy hover:underline inline-flex items-center gap-1"
                  >
                    <Sparkles className="w-3 h-3" /> Editar / Abrir Estúdio →
                  </Link>
                </div>
              </div>

              {v.currentScript && (
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                  {v.currentScript.scenesJson.map((sc) => (
                    <div
                      key={sc.sceneNumber}
                      className="text-xs bg-slate-50 border border-slate-100 rounded-lg p-2.5"
                    >
                      <div className="font-semibold text-slate-800 flex justify-between">
                        <span>
                          {String(sc.sceneNumber).padStart(2, '0')} · {sc.title} ({formatSceneType(sc.sceneType, lang)})
                        </span>
                        <span className="text-slate-400">{sc.durationSec}s</span>
                      </div>
                      <p className="text-slate-600 mt-1 line-clamp-2">{sc.narrationText}</p>
                    </div>
                  ))}
                </div>
              )}

              {v.latestRenderJob && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-slate-700 dark:text-[#CBD5E1]">
                      {formatStatus(v.latestRenderJob.status, lang)} ({v.latestRenderJob.progress}%)
                    </span>
                    <span className="text-slate-400">{v.latestRenderJob.resolution}</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className={`h-full ${
                        v.latestRenderJob.status === 'COMPLETED' ? 'bg-emerald-600' : 'bg-lagos-navy'
                      }`}
                      style={{ width: `${v.latestRenderJob.progress}%` }}
                    />
                  </div>
                  {v.latestRenderJob.status === 'COMPLETED' && (
                    <video
                      controls
                      className="w-full rounded-xl border border-slate-200 bg-slate-950 aspect-video"
                      src={withAuthQuery(
                        `/api/projects/${projectId}/productions/${v.production.id}/preview-video`,
                      )}
                    />
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Aprovação Final em Lote */}
        <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2 font-display font-bold text-lg text-lagos-navy dark:text-[#F8FAFC]">
            <ShieldCheck className="w-5 h-5 text-lagos-cyan" />
            {lang === 'en' ? 'Preview & Batch Final Approval' : 'Pré-visualização e Aprovação Final em Lote'}
          </div>

          {allFinalApproved ? (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 font-semibold">
              Todos os 5 vídeos deste pacote modular possuem aprovação final registrada e estão liberados para exportação!
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-slate-700">
                <label className="flex items-center gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <input
                    type="checkbox"
                    checked={audioReviewed}
                    onChange={(e) => setAudioReviewed(e.target.checked)}
                  />
                  Áudio PT-BR e legendas revisados nos 5 vídeos
                </label>
                <label className="flex items-center gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <input
                    type="checkbox"
                    checked={dataVerified}
                    onChange={(e) => setDataVerified(e.target.checked)}
                  />
                  Indicadores travados e bases separadas validados
                </label>
                <label className="flex items-center gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <input
                    type="checkbox"
                    checked={brandVerified}
                    onChange={(e) => setBrandVerified(e.target.checked)}
                  />
                  Identidade visual {data.project.clientName} × Lagos conferida
                </label>
              </div>
              <button
                type="button"
                disabled={busy || !allRendered || !audioReviewed || !dataVerified || !brandVerified}
                onClick={handleBatchFinalApprove}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold disabled:opacity-45 inline-flex items-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4" />
                {allRendered
                  ? (lang === 'en' ? 'Approve Full Series (5 Videos)' : 'Aprovar Pacote Completo (5 Vídeos)')
                  : (lang === 'en' ? 'Finish rendering all 5 videos to unlock batch approval' : 'Conclua a renderização dos 5 vídeos para liberar a aprovação em lote')}
              </button>
            </div>
          )}
        </div>
      </main>

      <SecurityFooter />
    </div>
  );
}
