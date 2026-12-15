'use client';
/**
 * Estúdio completo da produção organizado em 4 passos guiados:
 * 1. Dados (PDF / Planilha), 2. Roteiro & Voz, 3. Pré-visualização & Aprovação, 4. Exportação Drive.
 * Também exibe custos isolados, histórico auditado e exclusão da produção.
 */

import { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Check, Trash2 } from 'lucide-react';
import type { AvatarMode, BrandKit, OutputFormat, Periodicity, ScriptScene, VisualStyle } from '@lagos/shared';
import { apiFetch, ApiError } from '@/lib/api';
import { formatPeriodicity, formatRole, formatStatus } from '@/lib/i18n';
import { CostDashboardCard } from '@/components/CostDashboardCard';
import { DeleteProductionModal } from '@/components/DeleteProductionModal';
import { HistoryTimeline, type HistoryEntry } from '@/components/HistoryTimeline';
import { useLanguage } from '@/components/LanguageProvider';
import { Step1DataUpload } from '@/components/Step1DataUpload';
import { Step2PromptScript } from '@/components/Step2PromptScript';
import { Step3VoiceRender } from '@/components/Step3VoiceRender';
import { Step4ApproveExport } from '@/components/Step4ApproveExport';
import { SecurityFooter, TopNavbar, type CurrentUser } from '@/components/TopNavbar';

type StepKey = 1 | 2 | 3 | 4;

interface ProductionDetailPayload {
  production: {
    id: string;
    title: string;
    periodicity: Periodicity;
    outputFormat?: OutputFormat;
    referencePeriod: string;
    selectedStyle: VisualStyle;
    selectedVoiceId: string;
    speechRate?: number;
    avatarMode?: AvatarMode;
    status: string;
    currentScriptVersionId: string | null;
    currentRenderJobId: string | null;
  };
  config: {
    brandKitJson: BrandKit;
    allowedStyles: string[];
    defaultStyle: VisualStyle;
    allowedFormats?: string[];
    defaultFormat?: OutputFormat;
    avatarEnabled?: boolean;
    allowInternalCartoonAvatar?: boolean;
    allowHeygenRealistic?: boolean;
    heygenAvatarId?: string | null;
    voiceConfigJson: {
      voiceId: string;
      autoDucking: boolean;
    };
  };
  documents: Array<{
    id: string;
    filename: string;
    storageKey?: string;
    pageCount: number;
    fileSizeBytes: number;
    dayOfWeek: number | null;
    segmentsJson: Array<{
      id: string;
      sectionTitle: string;
      summary: string;
      pageRange: string;
    }>;
  }>;
  spreadsheetImports: Array<{
    id: string;
    sourceType: string;
    filenameOrUrl: string;
    dayOfWeek: number | null;
    validationStatus: string;
    warningsAcknowledged: boolean;
    issuesJson: Array<{
      severity: 'ERROR' | 'WARNING';
      code: string;
      sheetName: string;
      rowNumber?: number;
      columnName?: string;
      message: string;
    }>;
  }>;
  quarterlySources: Array<{
    id: string;
    monthSlot: number;
    monthLabel: string;
    sourceProductionId: string;
  }>;
  monthlyCandidates: Array<{
    id: string;
    title: string;
    referencePeriod: string;
    status: string;
  }>;
  indicators: Array<{
    id: string;
    indicatorKey: string;
    label: string;
    valueText: string;
    numericValue: number | null;
    deltaText: string | null;
    category: string;
    sourceKind: string;
    sourceSheetName: string | null;
    sourceRowNumber: number | null;
    sourcePage: number;
    wasFormulaCalculated: boolean;
    isLocked: boolean;
  }>;
  latestValidation: {
    overallPassed: boolean;
    checksJson: Array<{
      ruleCode: string;
      label: string;
      status: 'PASSED' | 'WARNING' | 'FAILED';
      detail: string;
    }>;
  } | null;
  analytics: {
    completenessJson: {
      isComplete: boolean;
      expectedCount: number;
      presentCount: number;
      presentLabels: string[];
      missingLabels: string[];
      missingDays: number[];
      missingMonthSlots: number[];
    };
    comparisonsJson: Array<{
      indicatorKey: string;
      label: string;
      currentValue: string;
      previousValue: string;
      deltaPct: string;
    }>;
    trendsJson: Array<{
      metric: string;
      direction: string;
      insight: string;
    }>;
  } | null;
  scripts: Array<{
    id: string;
    versionNumber: number;
    origin: string;
    promptText: string | null;
    changeSummary: string;
    scenesJson: ScriptScene[];
    totalDurationSec: number;
    approvalStatus: string;
    createdAt: string;
  }>;
  renderJobs: Array<{
    id: string;
    scriptVersionId: string;
    voiceId: string;
    visualStyle: string;
    outputFormat?: string;
    speechRate?: number;
    avatarMode?: string;
    autoDucking: boolean;
    status: string;
    progress: number;
    stageMessage: string;
    resolution: string;
    durationSec: number | null;
    audioTracksJson?: Array<{
      sceneNumber: number;
      durationSec: number;
      sceneDurationSec?: number;
      durationInFrames?: number;
      providerName?: string;
    }>;
    errorMessage: string | null;
    createdAt: string;
  }>;
  approvals: Array<{
    id: string;
    stage: string;
    decision: string;
    scriptVersionId: string;
    renderJobId: string | null;
    decidedAt: string;
  }>;
  exports: Array<{
    id: string;
    exportedFilename: string;
    outputFormat?: string;
    speechRate?: number;
    avatarMode?: string;
    driveFolderId: string;
    driveWebViewLink: string;
    deliveryStatus?: string;
    clientDriveFolderId?: string | null;
    clientShareLink?: string | null;
    exportedAt: string;
  }>;
  history: HistoryEntry[];
}

/**
 * Workspace principal de edição, renderização, revisão e entrega de uma produção individual.
 */
export default function ProductionWorkspacePage({
  params,
}: {
  params: Promise<{ projectId: string; productionId: string }>;
}) {
  const { projectId, productionId } = use(params);
  const router = useRouter();
  const { lang, t } = useLanguage();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [project, setProject] = useState<{
    slug?: string;
    name: string;
    clientName: string;
    isInternal: boolean;
    clientDriveFolderId?: string | null;
    driveSubfolderName?: string | null;
  } | null>(null);
  const [role, setRole] = useState<string>('');
  const [driveFolderId, setDriveFolderId] = useState('');
  const [detail, setDetail] = useState<ProductionDetailPayload | null>(null);
  const [activeStep, setActiveStep] = useState<StepKey>(1);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Recarrega sessão, dados do cliente, pasta global do Drive e estado completo da produção. */
  const refresh = useCallback(async () => {
    try {
      const [me, projRes, sysRes, prodRes] = await Promise.all([
        apiFetch<{ user: CurrentUser }>('/api/auth/me'),
        apiFetch<{
          project: {
            slug?: string;
            name: string;
            clientName: string;
            isInternal: boolean;
            clientDriveFolderId?: string | null;
            driveSubfolderName?: string | null;
          };
          role: string;
        }>(`/api/projects/${projectId}`),
        apiFetch<{ settings: { driveExportFolderId: string } }>('/api/system/settings'),
        apiFetch<ProductionDetailPayload>(
          `/api/projects/${projectId}/productions/${productionId}`,
        ),
      ]);
      setUser(me.user);
      setProject(projRes.project);
      setRole(projRes.role);
      setDriveFolderId(sysRes.settings.driveExportFolderId);
      setDetail(prodRes);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.push('/login');
      } else if (err instanceof ApiError) {
        setError(err.message);
      }
    }
  }, [projectId, productionId, router]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Regras de permissão derivadas do papel global e do papel específico neste workspace
  const isGlobalAdmin = user?.globalRole === 'ADMIN_LAGOS';
  const canEdit = isGlobalAdmin || role === 'PROJECT_ADMIN' || role === 'ANALISTA';
  const canApprove = isGlobalAdmin || role === 'PROJECT_ADMIN' || role === 'APROVADOR';
  const canExport =
    isGlobalAdmin || role === 'PROJECT_ADMIN' || role === 'ANALISTA' || role === 'APROVADOR';
  const canDelete =
    isGlobalAdmin ||
    user?.globalRole === 'GESTAO_PROJETOS' ||
    role === 'PROJECT_ADMIN' ||
    role === 'ANALISTA';

  const steps: Array<{ num: StepKey; label: string }> = [
    { num: 1, label: t.step1Label },
    { num: 2, label: t.step2Label },
    { num: 3, label: t.step3Label },
    { num: 4, label: t.step4Label },
  ];

  // Verifica se existe aprovação humana final válida para o render e versão de roteiro atuais
  const activeScript = detail?.scripts[0] ?? null;
  const activeRenderJob = detail?.renderJobs[0] ?? null;
  const finalApproval =
    detail?.approvals.find(
      (a) =>
        a.stage === 'FINAL_VIDEO' &&
        a.decision === 'APPROVED' &&
        a.renderJobId === activeRenderJob?.id &&
        a.scriptVersionId === detail.production.currentScriptVersionId,
    ) ?? null;

  return (
    <div className="min-h-screen flex flex-col bg-lagos-surface dark:bg-[#090D16]">
      <TopNavbar user={user} projectRoleLabel={role ? formatRole(role, lang) : undefined} />

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-7 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <Link
              href={`/projetos/${projectId}`}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-[#94A3B8] hover:text-lagos-navy"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> {project?.name || t.navClients}
            </Link>
            <h1 className="font-display text-2xl font-bold text-lagos-navy dark:text-lagos-cyan">
              {detail?.production.title || (lang === 'en' ? 'Loading production...' : 'Carregando produção...')}
            </h1>
          </div>

          {detail && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#2D3748] text-slate-700 dark:text-[#F8FAFC]">
                {project?.name} · {formatPeriodicity(detail.production.periodicity, lang)} ·{' '}
                {detail.production.referencePeriod}
              </span>
              <span className="text-xs font-bold px-3 py-1.5 rounded-xl bg-lagos-navy text-white">
                {formatStatus(detail.production.status, lang)}
              </span>
              {canDelete && (
                <button
                  type="button"
                  onClick={() => setDeleteModalOpen(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-100"
                >
                  <Trash2 className="w-3.5 h-3.5" /> {t.deleteVideo}
                </button>
              )}
            </div>
          )}
        </div>

        {/* 4 Passos Visuais Claros */}
        <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-3 shadow-sm grid grid-cols-2 md:grid-cols-4 gap-2">
          {steps.map((s) => {
            const isCurrent = activeStep === s.num;
            const isPast = activeStep > s.num;
            return (
              <button
                key={s.num}
                type="button"
                onClick={() => setActiveStep(s.num)}
                className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-left text-xs font-semibold transition-all ${
                  isCurrent
                    ? 'bg-lagos-navy text-white'
                    : isPast
                      ? 'bg-indigo-50 dark:bg-[#1E293B] text-lagos-navy dark:text-lagos-cyan'
                      : 'text-slate-600 dark:text-[#94A3B8] hover:bg-slate-50 dark:hover:bg-[#1E293B]'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                    isCurrent
                      ? 'bg-lagos-cyan text-lagos-navy'
                      : isPast
                        ? 'bg-lagos-navy text-white'
                        : 'bg-slate-200 dark:bg-[#2D3748] text-slate-700 dark:text-[#F8FAFC]'
                  }`}
                >
                  {isPast ? <Check className="w-3.5 h-3.5" /> : s.num}
                </span>
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>

        {error && (
          <div className="bg-red-50 dark:bg-rose-950/50 border border-red-200 dark:border-rose-800 text-red-800 dark:text-rose-200 px-4 py-3 rounded-xl text-sm">
            {error}
          </div>
        )}

        {detail && (
          <div className="space-y-6">
            {activeStep === 1 && (
              <Step1DataUpload
                projectId={projectId}
                productionId={productionId}
                periodicity={detail.production.periodicity}
                canEdit={canEdit}
                documents={detail.documents}
                spreadsheetImports={detail.spreadsheetImports}
                quarterlySources={detail.quarterlySources}
                monthlyCandidates={detail.monthlyCandidates}
                indicators={detail.indicators}
                latestValidation={detail.latestValidation}
                analytics={detail.analytics}
                hasScript={detail.scripts.length > 0}
                onRefresh={refresh}
                onGoToScripts={() => setActiveStep(2)}
              />
            )}

            {activeStep === 2 && (
              <div className="space-y-6">
                <Step2PromptScript
                  projectId={projectId}
                  productionId={productionId}
                  projectName={project?.name || 'FEBRABAN'}
                  clientName={project?.clientName || 'FEBRABAN'}
                  productionTitle={detail.production.title}
                  referencePeriod={detail.production.referencePeriod}
                  periodicity={detail.production.periodicity}
                  visualStyle={detail.production.selectedStyle}
                  defaultVoiceId={
                    detail.production.selectedVoiceId || detail.config.voiceConfigJson.voiceId
                  }
                  initialSpeechRate={detail.production.speechRate ?? 1.0}
                  avatarMode={detail.production.avatarMode ?? 'NONE'}
                  heygenAvatarId={detail.config.heygenAvatarId ?? null}
                  brandKit={detail.config.brandKitJson}
                  scripts={detail.scripts}
                  canEdit={canEdit}
                  canApprove={canApprove}
                  onRefresh={refresh}
                />

                <Step3VoiceRender
                  projectId={projectId}
                  productionId={productionId}
                  clientName={project?.clientName || 'FEBRABAN'}
                  defaultVoiceId={
                    detail.production.selectedVoiceId || detail.config.voiceConfigJson.voiceId
                  }
                  speechRate={detail.production.speechRate ?? 1.0}
                  defaultStyle={detail.production.selectedStyle || detail.config.defaultStyle}
                  allowedStyles={detail.config.allowedStyles}
                  defaultFormat={
                    detail.production.outputFormat || detail.config.defaultFormat || 'VIDEO'
                  }
                  allowedFormats={detail.config.allowedFormats || ['VIDEO']}
                  isInternalProject={Boolean(project?.isInternal)}
                  avatarEnabled={Boolean(detail.config.avatarEnabled)}
                  allowInternalCartoonAvatar={Boolean(detail.config.allowInternalCartoonAvatar)}
                  allowHeygenRealistic={Boolean(detail.config.allowHeygenRealistic)}
                  defaultHeygenAvatarId={detail.config.heygenAvatarId ?? null}
                  autoDuckingDefault={detail.config.voiceConfigJson.autoDucking}
                  isScriptApproved={activeScript?.approvalStatus === 'APPROVED'}
                  canEdit={canEdit}
                  renderJobs={detail.renderJobs}
                  onRefresh={refresh}
                  onGoToApproval={() => setActiveStep(3)}
                />
              </div>
            )}

            {activeStep === 3 && (
              <Step4ApproveExport
                mode="preview_approval"
                projectId={projectId}
                productionId={productionId}
                productionTitle={detail.production.title}
                projectSlug={project?.slug}
                clientName={project?.clientName}
                driveSubfolderName={project?.driveSubfolderName ?? null}
                productionStatus={detail.production.status}
                currentScriptVersionId={detail.production.currentScriptVersionId}
                clientDriveFolderId={project?.clientDriveFolderId ?? null}
                isInternalProject={Boolean(project?.isInternal)}
                activeRenderJob={activeRenderJob}
                scenes={activeScript?.scenesJson ?? []}
                audioTracks={activeRenderJob?.audioTracksJson ?? []}
                renderedSpeechRate={activeRenderJob?.speechRate ?? detail.production.speechRate ?? 1.0}
                finalApproval={finalApproval}
                exportsList={detail.exports}
                driveFolderId={driveFolderId}
                canApproveFinal={canApprove}
                canExport={canExport}
                canDelete={canDelete}
                onRefresh={refresh}
                onDeleted={() => router.push(`/projetos/${projectId}`)}
                onBackToScript={() => setActiveStep(2)}
                onGoToExport={() => setActiveStep(4)}
              />
            )}

            {activeStep === 4 && (
              <Step4ApproveExport
                mode="export"
                projectId={projectId}
                productionId={productionId}
                productionTitle={detail.production.title}
                projectSlug={project?.slug}
                clientName={project?.clientName}
                driveSubfolderName={project?.driveSubfolderName ?? null}
                productionStatus={detail.production.status}
                currentScriptVersionId={detail.production.currentScriptVersionId}
                clientDriveFolderId={project?.clientDriveFolderId ?? null}
                isInternalProject={Boolean(project?.isInternal)}
                activeRenderJob={activeRenderJob}
                scenes={activeScript?.scenesJson ?? []}
                audioTracks={activeRenderJob?.audioTracksJson ?? []}
                renderedSpeechRate={activeRenderJob?.speechRate ?? detail.production.speechRate ?? 1.0}
                finalApproval={finalApproval}
                exportsList={detail.exports}
                driveFolderId={driveFolderId}
                canApproveFinal={canApprove}
                canExport={canExport}
                canDelete={canDelete}
                onRefresh={refresh}
                onDeleted={() => router.push(`/projetos/${projectId}`)}
                onBackToScript={() => setActiveStep(2)}
              />
            )}

            <CostDashboardCard projectId={projectId} productionId={productionId} />

            <HistoryTimeline entries={detail.history} />

            <DeleteProductionModal
              open={deleteModalOpen}
              projectId={projectId}
              productionId={productionId}
              productionTitle={detail.production.title}
              onClose={() => setDeleteModalOpen(false)}
              onDeleted={() => router.push(`/projetos/${projectId}`)}
            />
          </div>
        )}
      </main>

      <SecurityFooter />
    </div>
  );
}
