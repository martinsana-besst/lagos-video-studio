'use client';
/**
 * Passos 3 e 4 do fluxo: Pré-visualização sincronizada (vídeo, áudio, legendas VTT/SRT,
 * carrossel ou post), checklist de aprovação humana obrigatória e exportação para o Google Drive
 * com roteamento por subpasta de cliente e entrega final.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudUpload,
  ExternalLink,
  FileText,
  FolderGit2,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  clampSpeechRate,
  resolveClientDriveSubfolderName,
  SPEECH_RATE_MAX,
  SPEECH_RATE_MIN,
  SPEECH_RATE_PRESETS,
  SPEECH_RATE_STEP,
  type ScriptScene,
} from '@lagos/shared';
import { apiFetch, ApiError, withAuthQuery } from '@/lib/api';
import { formatOutputFormat, formatVisualStyle } from '@/lib/i18n';
import { DeleteProductionModal } from './DeleteProductionModal';
import { useLanguage } from './LanguageProvider';

interface AudioTrackTiming {
  sceneNumber: number;
  durationSec: number;
  sceneDurationSec?: number;
  durationInFrames?: number;
  providerName?: string;
}

interface Step4Props {
  mode?: 'all' | 'preview_approval' | 'export';
  projectId: string;
  productionId: string;
  productionTitle?: string;
  projectSlug?: string;
  clientName?: string;
  driveSubfolderName?: string | null;
  productionStatus: string;
  currentScriptVersionId: string | null;
  clientDriveFolderId?: string | null;
  isInternalProject?: boolean;
  scenes?: ScriptScene[];
  audioTracks?: AudioTrackTiming[];
  renderedSpeechRate?: number;
  activeRenderJob: {
    id: string;
    scriptVersionId: string;
    status: string;
    resolution: string;
    durationSec: number | null;
    visualStyle: string;
    outputFormat?: string;
    avatarMode?: string;
  } | null;
  finalApproval: {
    id: string;
    renderJobId: string | null;
    scriptVersionId: string;
    decidedAt: string;
  } | null;
  exportsList: Array<{
    id: string;
    exportedFilename: string;
    outputFormat?: string;
    avatarMode?: string;
    driveFolderId: string;
    driveWebViewLink: string;
    deliveryStatus?: string;
    clientDriveFolderId?: string | null;
    clientShareLink?: string | null;
    exportedAt: string;
  }>;
  driveFolderId: string;
  canApproveFinal: boolean;
  canExport: boolean;
  canDelete?: boolean;
  onRefresh: () => Promise<void>;
  onDeleted?: () => void | Promise<void>;
  onBackToScript?: () => void;
  onGoToExport?: () => void;
}

/**
 * Painel modular que exibe a revisão/aprovação final, a exportação para o Drive ou ambos.
 */
export function Step4ApproveExport({
  mode = 'all',
  projectId,
  productionId,
  productionTitle = 'Produção',
  projectSlug,
  clientName,
  driveSubfolderName,
  productionStatus,
  currentScriptVersionId,
  clientDriveFolderId,
  isInternalProject = false,
  scenes = [],
  audioTracks = [],
  renderedSpeechRate = 1.0,
  activeRenderJob,
  finalApproval,
  exportsList,
  driveFolderId,
  canApproveFinal,
  canExport,
  canDelete = false,
  onRefresh,
  onDeleted,
  onBackToScript,
  onGoToExport,
}: Step4Props) {
  const { lang } = useLanguage();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [audioReviewed, setAudioReviewed] = useState(false);
  const [dataVerified, setDataVerified] = useState(false);
  const [brandVerified, setBrandVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [targetClientFolder, setTargetClientFolder] = useState(clientDriveFolderId ?? '');
  const [carouselSlides, setCarouselSlides] = useState<Array<{ slideNumber: number; title: string; svgMarkup?: string }>>([]);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(activeRenderJob?.durationSec ?? 0);
  const [reviewPlaybackRate, setReviewPlaybackRate] = useState(1.0);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Determina a subpasta automática de destino no Google Drive respeitando isolamento interno
  const isRenderReady = activeRenderJob && activeRenderJob.status === 'COMPLETED';
  const targetSubfolderName = resolveClientDriveSubfolderName({
    slug: projectSlug ?? '',
    clientName: clientName ?? '',
    isInternal: isInternalProject,
    driveSubfolderName,
  });

  // Quando o formato renderizado é CAROUSEL, busca os slides SVG para navegação interativa
  useEffect(() => {
    if (!isRenderReady || activeRenderJob?.outputFormat !== 'CAROUSEL') return;
    fetch(withAuthQuery(`/api/projects/${projectId}/productions/${productionId}/preview-video`), {
      credentials: 'include',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((deck) => {
        if (deck && Array.isArray(deck.slides)) {
          setCarouselSlides(deck.slides);
          setActiveSlideIdx(0);
        }
      })
      .catch(() => {});
  }, [isRenderReady, activeRenderJob?.id, activeRenderJob?.outputFormat, projectId, productionId]);

  // Soma a duração total esperada com base nas faixas de narração geradas para cada cena
  const syncedScenesTotalSec = useMemo(() => {
    if (scenes.length === 0) return activeRenderJob?.durationSec ?? 0;
    return scenes.reduce((acc, sc) => {
      const tr = audioTracks.find((t) => t.sceneNumber === sc.sceneNumber);
      const dur = tr?.sceneDurationSec ?? (tr ? tr.durationSec + 0.4 : sc.durationSec);
      return acc + Math.max(1, dur);
    }, 0);
  }, [scenes, audioTracks, activeRenderJob?.durationSec]);

  // Monta a timeline proporcional ao tempo real do vídeo para permitir seek preciso por cena
  const sceneTimeline = useMemo(() => {
    if (scenes.length === 0) return [];
    const baseTotal = Math.max(1, syncedScenesTotalSec);
    const effectiveTotal = videoDuration > 0 ? videoDuration : baseTotal;
    const scale = effectiveTotal / baseTotal;
    let cursor = 0;
    return scenes.map((sc) => {
      const tr = audioTracks.find((t) => t.sceneNumber === sc.sceneNumber);
      const rawAudioDur = tr?.durationSec ?? null;
      const syncedDur = tr?.sceneDurationSec ?? (tr ? tr.durationSec + 0.4 : sc.durationSec);
      const scaledDur = Math.max(1, syncedDur) * scale;
      const startSec = cursor;
      const endSec = cursor + scaledDur;
      cursor = endSec;
      return {
        sceneNumber: sc.sceneNumber,
        title: sc.title || sc.onScreenTitle,
        narrationText: sc.narrationText,
        sourceCitation: sc.sourceCitation,
        displaySec: syncedDur,
        audioOnlySec: rawAudioDur,
        startSec,
        endSec,
        durationPct: (scaledDur / effectiveTotal) * 100,
      };
    });
  }, [scenes, audioTracks, syncedScenesTotalSec, videoDuration]);

  const activeTimelineScene =
    sceneTimeline.find((s) => currentTime >= s.startSec && currentTime < s.endSec) ??
    sceneTimeline[0] ??
    null;

  /** Formata segundos inteiros no padrão MM:SS para exibição no player de revisão. */
  function formatSec(sec: number): string {
    const clean = Math.max(0, Math.floor(sec));
    const m = Math.floor(clean / 60);
    const s = clean % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  /** Alterna reprodução e pausa do vídeo sincronizando estado mudo e volume. */
  function handleTogglePlay() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.muted = isMuted;
      v.volume = volume;
      void v.play();
    } else {
      v.pause();
    }
  }

  /** Alterna áudio mudo mantendo o controle de volume consistente com o elemento `<video>`. */
  function handleToggleMute() {
    const v = videoRef.current;
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (v) v.muted = nextMuted;
  }

  /** Atualiza o nível de volume do player e desativa/ativa mudo automaticamente em 0. */
  function handleVolumeChange(nextVol: number) {
    setVolume(nextVol);
    const nextMuted = nextVol === 0;
    setIsMuted(nextMuted);
    if (videoRef.current) {
      videoRef.current.volume = nextVol;
      videoRef.current.muted = nextMuted;
    }
  }

  /** Posiciona o vídeo diretamente no início da cena clicada na timeline sincronizada. */
  function handleSeekToScene(startSec: number) {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, startSec);
    setCurrentTime(Math.max(0, startSec));
  }

  /** Ajusta a velocidade de revisão do vídeo preservando o timbre natural da locução. */
  function handleReviewRateChange(nextRate: number) {
    const clean = clampSpeechRate(nextRate);
    setReviewPlaybackRate(clean);
    const v = videoRef.current;
    if (v) {
      v.preservesPitch = true;
      (v as HTMLVideoElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = true;
      v.playbackRate = clean;
    }
  }

  // Confirma se a aprovação humana final corresponde exatamente ao render e roteiro vigentes
  const isApprovedForCurrentRender = Boolean(
    finalApproval &&
      activeRenderJob &&
      finalApproval.renderJobId === activeRenderJob.id &&
      finalApproval.scriptVersionId === currentScriptVersionId &&
      (productionStatus === 'FINAL_APPROVED' || productionStatus === 'EXPORTED'),
  );

  /** Registra a aprovação humana final mediante checklist completo para liberar a exportação. */
  async function handleApproveFinal() {
    if (!activeRenderJob) return;
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch(
        `/api/projects/${projectId}/productions/${productionId}/approve-final-video`,
        {
          method: 'POST',
          body: JSON.stringify({
            renderJobId: activeRenderJob.id,
            checklist: {
              audioReviewed: true,
              dataVerified: true,
              brandVerified: true,
            },
          }),
        },
      );
      setSuccessMsg(
        lang === 'en'
          ? 'Final approval recorded! Drive export is now unlocked.'
          : 'Aprovação final registrada! A exportação para o Google Drive foi liberada.',
      );
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : lang === 'en'
            ? 'Error recording final approval'
            : 'Erro ao aprovar vídeo final',
      );
    } finally {
      setBusy(false);
    }
  }

  /** Exporta o arquivo final aprovado para a subpasta automática do cliente no Google Drive. */
  async function handleExport() {
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await apiFetch<{ exportRecord: { exportedFilename: string; driveFolderId: string } }>(
        `/api/projects/${projectId}/productions/${productionId}/export`,
        { method: 'POST' },
      );
      setSuccessMsg(
        lang === 'en'
          ? `Exported to client subfolder (${res.exportRecord.driveFolderId}): ${res.exportRecord.exportedFilename}`
          : `Exportação enviada para a subpasta do cliente (${res.exportRecord.driveFolderId}): ${res.exportRecord.exportedFilename}`,
      );
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : lang === 'en'
            ? 'Error exporting to Google Drive'
            : 'Erro ao exportar para o Google Drive',
      );
    } finally {
      setBusy(false);
    }
  }

  /** Despacha a entrega para a pasta dedicada do cliente (bloqueado em produções internas). */
  async function handleDeliverToClient(exportRecordId: string) {
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const folderOverride = targetClientFolder.trim() || undefined;
      const res = await apiFetch<{
        exportRecord: { clientDriveFolderId: string; clientShareLink: string };
      }>(`/api/projects/${projectId}/productions/${productionId}/deliver-to-client`, {
        method: 'POST',
        body: JSON.stringify({
          exportRecordId,
          targetClientFolderId: folderOverride,
        }),
      });
      setSuccessMsg(
        lang === 'en'
          ? `Delivered to client Drive folder (${res.exportRecord.clientDriveFolderId})!`
          : `Arquivo entregue na pasta dedicada do cliente (${res.exportRecord.clientDriveFolderId})!`,
      );
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : lang === 'en'
            ? 'Error delivering to client folder'
            : 'Erro ao entregar para pasta do cliente',
      );
    } finally {
      setBusy(false);
    }
  }

  if (!isRenderReady) {
    return (
      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-8 text-center text-slate-600 dark:text-[#94A3B8]">
        {lang === 'en'
          ? 'Finish rendering the video in Step 2 (Script & Voice) to preview, approve, and export.'
          : 'Conclua a renderização no Passo 2 (Roteiro & Voz) para realizar a pré-visualização, aprovação e exportação.'}
      </div>
    );
  }

  const showPreviewPanel = mode === 'all' || mode === 'preview_approval';
  const showExportPanel = mode === 'all' || mode === 'export';

  return (
    <div className="space-y-6">
      {error && (
        <div className="bg-red-50 dark:bg-rose-950/50 border border-red-200 dark:border-rose-800 text-red-800 dark:text-rose-200 px-4 py-3 rounded-xl text-sm">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 px-4 py-3 rounded-xl text-sm">
          {successMsg}
        </div>
      )}

      {showPreviewPanel && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Player MP4 Final */}
          <div className="lg:col-span-8 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display font-bold text-lg text-slate-900 dark:text-[#F8FAFC]">
                  {lang === 'en' ? 'Preview & Final Approval' : 'Pré-visualização & Aprovação Final'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-[#94A3B8]">
                  {lang === 'en'
                    ? 'Review video, voiceover, and synced captions before unlocking Drive export.'
                    : 'Assista ao material final com áudio e legendas antes de liberar a exportação.'}
                </p>
              </div>
              <span className="text-xs font-semibold px-3 py-1 rounded-full bg-slate-100 dark:bg-[#1E293B] text-slate-700 dark:text-[#F8FAFC] border border-transparent dark:border-[#2D3748]">
                {activeRenderJob.resolution} · {activeRenderJob.durationSec ?? '--'}s ·{' '}
                {formatVisualStyle(activeRenderJob.visualStyle, lang)}
              </span>
            </div>

            <div className="rounded-xl overflow-hidden bg-slate-950 border border-slate-200 dark:border-[#2D3748] aspect-video flex items-center justify-center">
              {activeRenderJob.outputFormat === 'AUDIO' ? (
                <div className="p-6 w-full text-center space-y-3 text-white">
                  <p className="text-xs text-slate-300">
                    {lang === 'en' ? 'Brazilian Portuguese Narration' : 'Narração PT-BR'}
                  </p>
                  <audio
                    key={activeRenderJob.id}
                    controls
                    className="w-full"
                    src={withAuthQuery(`/api/projects/${projectId}/productions/${productionId}/preview-video`)}
                  />
                </div>
              ) : activeRenderJob.outputFormat === 'POST' ? (
                <img
                  key={activeRenderJob.id}
                  alt={lang === 'en' ? 'Post Preview' : 'Pré-visualização do Post'}
                  className="max-h-full max-w-full object-contain"
                  src={withAuthQuery(`/api/projects/${projectId}/productions/${productionId}/preview-video`)}
                />
              ) : activeRenderJob.outputFormat === 'CAROUSEL' ? (
                <div className="p-4 w-full h-full flex flex-col items-center justify-between text-white gap-2">
                  {carouselSlides.length > 0 && carouselSlides[activeSlideIdx]?.svgMarkup ? (
                    <>
                      <div className="flex items-center justify-between w-full text-xs px-2">
                        <button
                          type="button"
                          onClick={() => setActiveSlideIdx((i) => Math.max(0, i - 1))}
                          disabled={activeSlideIdx === 0}
                          className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-35 inline-flex items-center gap-1"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" /> {lang === 'en' ? 'Prev' : 'Anterior'}
                        </button>
                        <span className="font-semibold text-lagos-cyan">
                          Slide {activeSlideIdx + 1} / {carouselSlides.length} · {carouselSlides[activeSlideIdx]?.title}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveSlideIdx((i) => Math.min(carouselSlides.length - 1, i + 1))
                          }
                          disabled={activeSlideIdx === carouselSlides.length - 1}
                          className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-35 inline-flex items-center gap-1"
                        >
                          {lang === 'en' ? 'Next' : 'Próximo'} <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <img
                        alt={`Slide ${activeSlideIdx + 1}`}
                        className="max-h-72 object-contain rounded-lg border border-white/15"
                        src={`data:image/svg+xml;utf8,${encodeURIComponent(carouselSlides[activeSlideIdx].svgMarkup!)}`}
                      />
                    </>
                  ) : (
                    <p className="text-sm font-semibold">
                      {formatOutputFormat('CAROUSEL', lang)}
                    </p>
                  )}
                </div>
              ) : (
                <video
                  ref={videoRef}
                  key={activeRenderJob.id}
                  controls
                  muted={false}
                  playsInline
                  preload="metadata"
                  crossOrigin="use-credentials"
                  onLoadedMetadata={(e) => {
                    const v = e.currentTarget;
                    v.muted = isMuted;
                    v.volume = volume;
                    v.preservesPitch = true;
                    (v as HTMLVideoElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = true;
                    v.playbackRate = reviewPlaybackRate;
                    if (Number.isFinite(v.duration) && v.duration > 0) {
                      setVideoDuration(v.duration);
                    }
                  }}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                  className="w-full h-full"
                  src={withAuthQuery(`/api/projects/${projectId}/productions/${productionId}/preview-video`)}
                >
                  <track
                    kind="subtitles"
                    srcLang="pt-BR"
                    label="Português (BR)"
                    src={withAuthQuery(`/api/projects/${projectId}/productions/${productionId}/captions.vtt`)}
                    default
                  />
                </video>
              )}
            </div>

            {activeRenderJob.outputFormat !== 'POST' &&
              activeRenderJob.outputFormat !== 'CAROUSEL' &&
              activeRenderJob.outputFormat !== 'AUDIO' && (
                <div className="rounded-xl bg-slate-50 dark:bg-[#1E293B] border border-slate-200 dark:border-[#2D3748] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleTogglePlay}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-lagos-navy text-white text-xs font-semibold hover:bg-lagos-deep"
                      >
                        {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                        {isPlaying
                          ? lang === 'en'
                            ? 'Pause'
                            : 'Pausar'
                          : lang === 'en'
                            ? 'Play with Audio'
                            : 'Reproduzir com Áudio'}
                      </button>
                      <span className="text-xs font-mono text-slate-600 dark:text-[#94A3B8]">
                        {formatSec(currentTime / reviewPlaybackRate)} / {formatSec(videoDuration / reviewPlaybackRate)}
                        {Math.abs(renderedSpeechRate - 1.0) >= 0.01 && (
                          <span className="ml-2 font-sans font-semibold text-lagos-navy dark:text-lagos-cyan">
                            · {lang === 'en' ? 'Rendered pace' : 'Ritmo renderizado'}: {renderedSpeechRate.toFixed(2)}x
                          </span>
                        )}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-bold text-slate-600 dark:text-[#94A3B8]">
                        {lang === 'en' ? 'Speed' : 'Velocidade'}: {reviewPlaybackRate.toFixed(2)}x
                      </span>
                      <div className="flex items-center gap-1">
                        {SPEECH_RATE_PRESETS.map((preset) => {
                          const active = Math.abs(reviewPlaybackRate - preset.value) < 0.01;
                          return (
                            <button
                              key={preset.value}
                              type="button"
                              onClick={() => handleReviewRateChange(preset.value)}
                              className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${
                                active
                                  ? 'bg-lagos-navy text-white border-lagos-navy'
                                  : 'bg-white dark:bg-[#111827] text-slate-700 dark:text-[#F8FAFC] border-slate-200 dark:border-[#2D3748]'
                              }`}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                      <input
                        type="range"
                        min={SPEECH_RATE_MIN}
                        max={SPEECH_RATE_MAX}
                        step={SPEECH_RATE_STEP}
                        value={reviewPlaybackRate}
                        onChange={(e) => handleReviewRateChange(Number(e.target.value))}
                        aria-label={lang === 'en' ? 'Playback speed' : 'Velocidade de reprodução'}
                        className="w-24 accent-lagos-navy"
                      />
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleToggleMute}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-[#2D3748] bg-white dark:bg-[#111827] text-slate-700 dark:text-[#F8FAFC] text-xs font-semibold"
                      >
                        {isMuted ? (
                          <VolumeX className="w-3.5 h-3.5 text-rose-500" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5 text-emerald-500" />
                        )}
                        {isMuted
                          ? lang === 'en'
                            ? 'Muted'
                            : 'Mudo'
                          : lang === 'en'
                            ? 'Audio On'
                            : 'Som Ativo'}
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={isMuted ? 0 : volume}
                        onChange={(e) => handleVolumeChange(Number(e.target.value))}
                        aria-label="Volume"
                        className="w-24 accent-lagos-navy"
                      />
                    </div>
                  </div>

                  {sceneTimeline.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#94A3B8]">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-lagos-cyan" />
                          {lang === 'en'
                            ? `Synced Scene Timeline · Total ${(syncedScenesTotalSec / reviewPlaybackRate).toFixed(1)}s`
                            : `Timeline Sincronizada por Narração · Total ${(syncedScenesTotalSec / reviewPlaybackRate).toFixed(1)}s`}
                        </span>
                        <span className="flex items-center gap-2 font-semibold normal-case">
                          <a
                            href={withAuthQuery(`/api/projects/${projectId}/productions/${productionId}/captions.vtt`)}
                            download="legendas.vtt"
                            className="inline-flex items-center gap-1 text-lagos-navy dark:text-lagos-cyan hover:underline"
                          >
                            <FileText className="w-3 h-3" /> .VTT
                          </a>
                          <a
                            href={withAuthQuery(`/api/projects/${projectId}/productions/${productionId}/captions.vtt?format=srt`)}
                            download="legendas.srt"
                            className="inline-flex items-center gap-1 text-lagos-navy dark:text-lagos-cyan hover:underline"
                          >
                            <FileText className="w-3 h-3" /> .SRT
                          </a>
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {sceneTimeline.map((sc) => {
                          const isActive = activeTimelineScene?.sceneNumber === sc.sceneNumber;
                          return (
                            <button
                              key={sc.sceneNumber}
                              type="button"
                              onClick={() => handleSeekToScene(sc.startSec)}
                              className={`text-left px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                                isActive
                                  ? 'bg-lagos-navy text-white border-lagos-navy'
                                  : 'bg-white dark:bg-[#111827] text-slate-700 dark:text-[#F8FAFC] border-slate-200 dark:border-[#2D3748] hover:bg-indigo-50'
                              }`}
                            >
                              {lang === 'en' ? 'Scene' : 'Cena'} {sc.sceneNumber} · {(sc.displaySec / reviewPlaybackRate).toFixed(1)}s
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {activeTimelineScene && (
                    <div className="rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#2D3748] px-3 py-2 text-xs space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-[#94A3B8]">
                        <span className="font-bold text-lagos-navy dark:text-lagos-cyan">
                          {lang === 'en' ? 'Captions · Scene' : 'Legenda · Cena'}{' '}
                          {String(activeTimelineScene.sceneNumber).padStart(2, '0')}
                        </span>
                        <span>
                          {lang === 'en' ? 'Source' : 'Fonte'}: {activeTimelineScene.sourceCitation}
                        </span>
                      </div>
                      <p className="text-slate-800 dark:text-[#F8FAFC]">{activeTimelineScene.narrationText}</p>
                    </div>
                  )}
                </div>
              )}
          </div>

          {/* Checklist de Aprovação Humana + Ações de Descarte */}
          <div className="lg:col-span-4 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-6 shadow-sm flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-lagos-navy dark:text-lagos-cyan font-display font-bold text-base">
                <ShieldCheck className="w-5 h-5 text-lagos-cyan" />
                {lang === 'en' ? 'Mandatory Human Approval' : 'Aprovação Humana Obrigatória'}
              </div>

              {isApprovedForCurrentRender ? (
                <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 space-y-2">
                  <div className="font-bold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    {lang === 'en' ? 'Final Video Approved' : 'Vídeo Final Aprovado'}
                  </div>
                  <div>
                    {lang === 'en' ? 'Approved on' : 'Registrado em'}{' '}
                    {new Date(finalApproval!.decidedAt).toLocaleString(lang === 'en' ? 'en-US' : 'pt-BR')}
                  </div>
                  {onGoToExport && (
                    <button
                      type="button"
                      onClick={onGoToExport}
                      className="w-full mt-2 py-2 px-3 rounded-lg bg-lagos-navy text-white text-xs font-bold hover:bg-lagos-deep"
                    >
                      {lang === 'en' ? 'Go to Drive Export →' : 'Ir para Exportação Drive →'}
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <label className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-[#F8FAFC] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={audioReviewed}
                      onChange={(e) => setAudioReviewed(e.target.checked)}
                      disabled={!canApproveFinal}
                      className="mt-1 accent-lagos-navy"
                    />
                    <span>
                      {lang === 'en'
                        ? 'I confirm voiceover and captions review'
                        : 'Confirmo revisão de áudio e legendas sincronizadas'}
                    </span>
                  </label>
                  <label className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-[#F8FAFC] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dataVerified}
                      onChange={(e) => setDataVerified(e.target.checked)}
                      disabled={!canApproveFinal}
                      className="mt-1 accent-lagos-navy"
                    />
                    <span>
                      {lang === 'en'
                        ? 'I confirm all data points match the source'
                        : 'Confirmo conferência dos indicadores da fonte'}
                    </span>
                  </label>
                  <label className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-[#F8FAFC] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={brandVerified}
                      onChange={(e) => setBrandVerified(e.target.checked)}
                      disabled={!canApproveFinal}
                      className="mt-1 accent-lagos-navy"
                    />
                    <span>
                      {lang === 'en'
                        ? 'I confirm Client + Lagos co-branding applied'
                        : 'Confirmo identidade visual Cliente + Lagos aplicada'}
                    </span>
                  </label>

                  <button
                    type="button"
                    disabled={
                      !canApproveFinal ||
                      busy ||
                      !audioReviewed ||
                      !dataVerified ||
                      !brandVerified
                    }
                    onClick={handleApproveFinal}
                    className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-45 flex items-center justify-center gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {canApproveFinal
                      ? lang === 'en'
                        ? 'Approve Final Video'
                        : 'Aprovar Vídeo Final'
                      : lang === 'en'
                        ? 'Only Approver can approve'
                        : 'Somente Aprovador pode aprovar'}
                  </button>
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-[#2D3748] space-y-2.5">
              <div className="grid grid-cols-1 gap-2">
                {onBackToScript && (
                  <button
                    type="button"
                    onClick={onBackToScript}
                    className="py-2 px-3 rounded-xl border border-slate-200 dark:border-[#2D3748] hover:bg-slate-50 dark:hover:bg-[#1E293B] text-slate-700 dark:text-[#F8FAFC] text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    {lang === 'en' ? 'Generate New Version' : 'Gerar Nova Versão'}
                  </button>
                )}
                {canDelete && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setDeleteModalOpen(true)}
                    className="py-2 px-3 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {lang === 'en' ? 'Delete Video' : 'Excluir Vídeo'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {showExportPanel && (
        <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-display font-bold text-lg text-slate-900 dark:text-[#F8FAFC] flex items-center gap-2">
                <FolderGit2 className="w-5 h-5 text-lagos-cyan" />
                {lang === 'en' ? 'Google Drive Export & Delivery' : 'Exportação Google Drive'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#94A3B8]">
                {lang === 'en'
                  ? `Official root folder: ${driveFolderId} · Client subfolder: ${targetSubfolderName}`
                  : `Pasta raiz oficial: ${driveFolderId} · Subpasta automática do cliente: ${targetSubfolderName}`}
              </p>
            </div>

            <button
              type="button"
              disabled={!isApprovedForCurrentRender || !canExport || busy}
              onClick={handleExport}
              className="py-3 px-6 rounded-xl bg-lagos-navy hover:bg-lagos-deep text-white text-sm font-bold disabled:opacity-40 flex items-center gap-2 transition-colors"
            >
              <CloudUpload className="w-4 h-4 text-lagos-cyan" />
              {lang === 'en' ? 'Export to Drive' : 'Exportação'}
            </button>
          </div>

          {activeRenderJob?.avatarMode === 'CARTOON_ANIME' && (
            <div className="flex items-center gap-2 text-xs text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl p-3">
              <Lock className="w-4 h-4 shrink-0" />
              <span>
                {lang === 'en'
                  ? 'Internal Cartoon Avatar lock: videos with Cartoon/Anime avatar can only be sent to "Institucional Lagos" and are blocked from external client folders.'
                  : 'Trava de segurança do Avatar Cartoon: vídeos com Avatar Ilustrado / Cartoon são de uso interno exclusivo na subpasta "Institucional Lagos" e bloqueados para pastas de clientes externos.'}
              </span>
            </div>
          )}

          {!isApprovedForCurrentRender && (
            <div className="flex items-center gap-2 text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl p-3">
              <Lock className="w-4 h-4 shrink-0" />
              <span>
                {lang === 'en'
                  ? 'Export is locked until final human approval is recorded in Step 3.'
                  : 'Exportação bloqueada até a aprovação humana final no Passo 3.'}
              </span>
            </div>
          )}

          {exportsList.length > 0 && (
            <div className="space-y-2.5 pt-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#94A3B8]">
                {lang === 'en' ? 'Drive Export Records' : 'Arquivos Exportados no Google Drive'}
              </h3>
              {exportsList.map((exp) => (
                <div
                  key={exp.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs"
                >
                  <div>
                    <div className="font-bold text-emerald-950 dark:text-emerald-200">
                      {exp.exportedFilename}{' '}
                      {exp.outputFormat ? `(${formatOutputFormat(exp.outputFormat, lang)})` : ''}
                    </div>
                    <div className="text-emerald-800 dark:text-emerald-300 mt-0.5">
                      Drive: <span className="font-mono">{exp.driveFolderId}</span> ·{' '}
                      <strong>
                        {exp.deliveryStatus === 'DELIVERED_TO_CLIENT'
                          ? lang === 'en'
                            ? `Delivered (${exp.clientDriveFolderId})`
                            : `Entregue (${exp.clientDriveFolderId})`
                          : lang === 'en'
                            ? 'Sent to client subfolder'
                            : 'Enviado para subpasta do cliente'}
                      </strong>{' '}
                      · {new Date(exp.exportedAt).toLocaleString(lang === 'en' ? 'en-US' : 'pt-BR')}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <a
                      href={exp.driveWebViewLink}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-[#111827] border border-emerald-300 dark:border-emerald-700 font-semibold text-lagos-navy dark:text-lagos-cyan hover:underline"
                    >
                      {lang === 'en' ? 'Open in Google Drive' : 'Abrir arquivo no Google Drive'}{' '}
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    {exp.clientShareLink ? (
                      <a
                        href={exp.clientShareLink}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300 hover:underline"
                      >
                        {lang === 'en' ? 'Client Link' : 'Link do cliente'}{' '}
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    ) : (
                      canExport && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {!clientDriveFolderId && (
                            <input
                              value={targetClientFolder}
                              onChange={(e) => setTargetClientFolder(e.target.value)}
                              placeholder={lang === 'en' ? 'Client Drive ID' : 'ID pasta cliente'}
                              className="rounded-lg border border-emerald-300 bg-white dark:bg-[#090D16] px-2 py-1 text-[11px] font-mono w-40"
                            />
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDeliverToClient(exp.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-lagos-navy text-white font-semibold hover:bg-lagos-deep disabled:opacity-50"
                          >
                            <Send className="w-3 h-3" />
                            {isInternalProject
                              ? lang === 'en'
                                ? 'Test Client Delivery Guard'
                                : 'Testar Bloqueio Interno'
                              : lang === 'en'
                                ? 'Notify Client Delivery'
                                : 'Disparar Entrega'}
                          </button>
                        </div>
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <DeleteProductionModal
        open={deleteModalOpen}
        projectId={projectId}
        productionId={productionId}
        productionTitle={productionTitle}
        onClose={() => setDeleteModalOpen(false)}
        onDeleted={async () => {
          if (onDeleted) {
            await onDeleted();
          } else {
            await onRefresh();
          }
        }}
      />
    </div>
  );
}
