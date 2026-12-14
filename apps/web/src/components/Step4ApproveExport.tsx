'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, CloudUpload, ExternalLink, Lock, Send, ShieldCheck } from 'lucide-react';
import { apiFetch, ApiError, withAuthQuery } from '@/lib/api';

interface Step4Props {
  projectId: string;
  productionId: string;
  productionStatus: string;
  currentScriptVersionId: string | null;
  clientDriveFolderId?: string | null;
  isInternalProject?: boolean;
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
  onRefresh: () => Promise<void>;
}

export function Step4ApproveExport({
  projectId,
  productionId,
  productionStatus,
  currentScriptVersionId,
  clientDriveFolderId,
  isInternalProject = false,
  activeRenderJob,
  finalApproval,
  exportsList,
  driveFolderId,
  canApproveFinal,
  canExport,
  onRefresh,
}: Step4Props) {
  const [audioReviewed, setAudioReviewed] = useState(false);
  const [dataVerified, setDataVerified] = useState(false);
  const [brandVerified, setBrandVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [targetClientFolder, setTargetClientFolder] = useState(clientDriveFolderId ?? '');
  const [carouselSlides, setCarouselSlides] = useState<Array<{ slideNumber: number; title: string; svgMarkup?: string }>>([]);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const isRenderReady = activeRenderJob && activeRenderJob.status === 'COMPLETED';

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
  const isApprovedForCurrentRender = Boolean(
    finalApproval &&
      activeRenderJob &&
      finalApproval.renderJobId === activeRenderJob.id &&
      finalApproval.scriptVersionId === currentScriptVersionId &&
      (productionStatus === 'FINAL_APPROVED' || productionStatus === 'EXPORTED'),
  );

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
      setSuccessMsg('Aprovação final registrada! O botão Exportação foi liberado.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao aprovar vídeo final');
    } finally {
      setBusy(false);
    }
  }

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
        `Exportação enviada para a pasta única no Google Drive (${res.exportRecord.driveFolderId}): ${res.exportRecord.exportedFilename}`,
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao exportar para o Drive');
    } finally {
      setBusy(false);
    }
  }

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
        `Arquivo movido para a pasta do cliente (${res.exportRecord.clientDriveFolderId}) e entrega disparada (RF-E06 a E08)!`,
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao entregar para pasta do cliente');
    } finally {
      setBusy(false);
    }
  }

  if (!isRenderReady) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-600">
        Conclua a renderização do vídeo MP4 na Etapa 3 para realizar a pré-visualização, aprovação final e Exportação.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-xl text-sm">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-3 rounded-xl text-sm">
          {successMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Player MP4 Final */}
        <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display font-bold text-lg text-slate-900">
                Player e Aprovação Final (RF-V01, RF-V04)
              </h2>
              <p className="text-xs text-slate-500">
                Assista ao MP4 renderizado antes de aprovar a entrega para o Google Drive.
              </p>
            </div>
            <span className="text-xs font-semibold px-3 py-1 rounded-full bg-slate-100 text-slate-700">
              {activeRenderJob.resolution} · {activeRenderJob.durationSec ?? '--'}s ·{' '}
              {activeRenderJob.visualStyle}
            </span>
          </div>

          <div className="rounded-xl overflow-hidden bg-slate-950 border border-slate-200 aspect-video flex items-center justify-center">
            {activeRenderJob.outputFormat === 'AUDIO' ? (
              <div className="p-6 w-full text-center space-y-3 text-white">
                <p className="text-xs text-slate-300">Narração PT-BR · Identidade Cliente + Lagos</p>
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
                alt="Pré-visualização do Post co-branded"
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
                        <ChevronLeft className="w-3.5 h-3.5" /> Anterior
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
                        Próximo <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <img
                      alt={`Slide ${activeSlideIdx + 1}`}
                      className="max-h-72 object-contain rounded-lg border border-white/15"
                      src={`data:image/svg+xml;utf8,${encodeURIComponent(carouselSlides[activeSlideIdx].svgMarkup!)}`}
                    />
                  </>
                ) : (
                  <p className="text-sm font-semibold">Carrossel Co-Branded Renderizado</p>
                )}
                <a
                  href={withAuthQuery(`/api/projects/${projectId}/productions/${productionId}/preview-video`)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs text-lagos-cyan underline"
                >
                  Baixar JSON completo dos slides <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            ) : (
              <video
                key={activeRenderJob.id}
                controls
                className="w-full h-full"
                src={withAuthQuery(`/api/projects/${projectId}/productions/${productionId}/preview-video`)}
              />
            )}
          </div>

          {exportsList.length > 0 && (
            <div className="space-y-2 pt-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Registros de Exportação e Entrega ao Cliente (RF-E04 a RF-E08)
              </h3>
              {exportsList.map((exp) => (
                <div
                  key={exp.id}
                  className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs"
                >
                  <div>
                    <div className="font-bold text-emerald-950">
                      {exp.exportedFilename}{' '}
                      {exp.outputFormat ? `(${exp.outputFormat})` : ''}
                    </div>
                    <div className="text-emerald-800">
                      Pasta única Drive: {exp.driveFolderId} · Status:{' '}
                      <strong>
                        {exp.deliveryStatus === 'DELIVERED_TO_CLIENT'
                          ? `Entregue ao cliente (${exp.clientDriveFolderId})`
                          : 'Na pasta única da empresa'}
                      </strong>{' '}
                      · {new Date(exp.exportedAt).toLocaleString('pt-BR')}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <a
                      href={exp.driveWebViewLink}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-lagos-navy hover:underline"
                    >
                      Pasta única <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    {exp.clientShareLink ? (
                      <a
                        href={exp.clientShareLink}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
                      >
                        Link do cliente <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    ) : (
                      canExport && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {!clientDriveFolderId && (
                            <input
                              value={targetClientFolder}
                              onChange={(e) => setTargetClientFolder(e.target.value)}
                              placeholder="ID pasta cliente (Drive)"
                              className="rounded-lg border border-emerald-300 bg-white px-2 py-1 text-[11px] font-mono w-40"
                            />
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDeliverToClient(exp.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-lagos-navy text-white font-semibold hover:bg-lagos-deep disabled:opacity-50"
                          >
                            <Send className="w-3 h-3" />
                            {isInternalProject
                              ? 'Testar Bloqueio Entrega Cliente'
                              : 'Mover para Pasta do Cliente'}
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

        {/* Checklist de Aprovação Humana + Botão "Exportação" */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-lagos-navy font-display font-bold text-base">
              <ShieldCheck className="w-5 h-5 text-lagos-cyan" />
              Aprovação Humana Obrigatória
            </div>

            {isApprovedForCurrentRender ? (
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> Vídeo Final Aprovado
                </div>
                <div>
                  Registrado em {new Date(finalApproval!.decidedAt).toLocaleString('pt-BR')}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={audioReviewed}
                    onChange={(e) => setAudioReviewed(e.target.checked)}
                    disabled={!canApproveFinal}
                    className="mt-1 accent-lagos-navy"
                  />
                  <span>Confirmo revisão de áudio e legendas sincronizadas</span>
                </label>
                <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={dataVerified}
                    onChange={(e) => setDataVerified(e.target.checked)}
                    disabled={!canApproveFinal}
                    className="mt-1 accent-lagos-navy"
                  />
                  <span>Confirmo conferência dos indicadores travados na fonte</span>
                </label>
                <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={brandVerified}
                    onChange={(e) => setBrandVerified(e.target.checked)}
                    disabled={!canApproveFinal}
                    className="mt-1 accent-lagos-navy"
                  />
                  <span>Confirmo identidade visual Cliente + Lagos aplicada</span>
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
                    ? 'Aprovar Vídeo Final (RF-V04)'
                    : 'Somente Aprovador pode aprovar'}
                </button>
                {!canApproveFinal && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2">
                    Perfil atual é somente edição/leitura; alterne para um perfil Aprovador ou Admin Lagos no topo para aprovar o portão RF-V04.
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div className="text-xs text-slate-500">
              <strong>Destino (RF-E04):</strong> Pasta única no Google Drive ({driveFolderId})
            </div>

            {!isApprovedForCurrentRender && (
              <div className="flex items-center gap-1.5 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                <Lock className="w-4 h-4 shrink-0" />
                <span>Exportação bloqueada até a aprovação humana final.</span>
              </div>
            )}

            {/* RF-E03: Botão renomeado para "Exportação" */}
            <button
              type="button"
              disabled={!isApprovedForCurrentRender || !canExport || busy}
              onClick={handleExport}
              className="w-full py-3 px-4 rounded-xl bg-lagos-navy hover:bg-lagos-deep text-white text-sm font-bold disabled:opacity-40 flex items-center justify-center gap-2 transition-colors"
            >
              <CloudUpload className="w-4 h-4 text-lagos-cyan" />
              Exportação
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
