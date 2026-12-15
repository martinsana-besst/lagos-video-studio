'use client';
/**
 * Página da Fila de Produção em tempo real.
 * Monitora trabalhos de narração, mixagem FFmpeg e renderização de vídeos nos clientes autorizados.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Activity, CheckCircle2, Clock, Film, Loader2, RefreshCw, XCircle } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { SecurityFooter, TopNavbar, type CurrentUser } from '@/components/TopNavbar';
import { useLanguage } from '@/components/LanguageProvider';
import { formatOutputFormat, formatStatus, formatVisualStyle } from '@/lib/i18n';

interface QueueJobRow {
  id: string;
  projectId: string;
  projectName: string;
  projectSlug: string;
  productionId: string;
  productionTitle: string;
  referencePeriod: string;
  outputFormat: string;
  aspectRatio?: string;
  renderVersion?: string;
  visualStyle: string;
  avatarMode: string;
  status: string;
  progress: number;
  stageMessage: string;
  errorMessage: string | null;
  resolution: string;
  durationSec: number | null;
  createdAt: string;
}

/**
 * Exibe contadores por status e progresso detalhado dos jobs de renderização com atualização automática.
 */
export default function RenderQueuePage() {
  const router = useRouter();
  const { lang, t } = useLanguage();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [jobs, setJobs] = useState<QueueJobRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /** Consulta o usuário atual e a lista mais recente de jobs na fila da API. */
  const loadQueue = useCallback(async () => {
    try {
      const [me, queueRes] = await Promise.all([
        apiFetch<{ user: CurrentUser }>('/api/auth/me'),
        apiFetch<{ renderJobs: QueueJobRow[] }>('/api/render-queue?limit=60'),
      ]);
      setUser(me.user);
      setJobs(queueRes.renderJobs);
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.push('/login');
        return;
      }
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar fila de produção');
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  // Verifica se há renderizações em andamento para ativar o polling periódico
  const hasActive = jobs.some((j) =>
    ['QUEUED', 'GENERATING_AUDIO', 'RENDERING_VIDEO', 'MIXING_FFMPEG'].includes(j.status),
  );

  // Atualiza a fila automaticamente a cada 2,5s enquanto houver jobs ativos
  useEffect(() => {
    if (!hasActive) return;
    const timer = setInterval(() => {
      void loadQueue();
    }, 2500);
    return () => clearInterval(timer);
  }, [hasActive, loadQueue]);

  const queuedCount = jobs.filter((j) => j.status === 'QUEUED').length;
  const activeCount = jobs.filter((j) =>
    ['GENERATING_AUDIO', 'RENDERING_VIDEO', 'MIXING_FFMPEG'].includes(j.status),
  ).length;
  const completedCount = jobs.filter((j) => j.status === 'COMPLETED').length;
  const failedCount = jobs.filter((j) => j.status === 'FAILED').length;

  return (
    <div className="min-h-screen flex flex-col bg-lagos-surface dark:bg-[#090D16]">
      <TopNavbar user={user} activeTab="fila" />

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-bold text-lagos-navy dark:text-[#F8FAFC]">
              {t.navQueue}
            </h1>
            <p className="text-sm text-slate-500 dark:text-[#94A3B8] mt-1">
              {lang === 'en'
                ? 'Real-time tracking of voiceover generation, MP4 rendering, and multi-format exports across your authorized clients.'
                : 'Acompanhamento em tempo real da narração, renderização de vídeos e saídas multi-formato nos clientes autorizados.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadQueue()}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-[#2D3748] bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-[#1E293B] text-xs font-semibold text-lagos-navy dark:text-[#F8FAFC] inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${hasActive ? 'animate-spin' : ''}`} />
            {lang === 'en' ? 'Refresh Queue' : 'Atualizar Fila'}
          </button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-4 flex items-center gap-3">
            <Clock className="w-7 h-7 text-slate-400" />
            <div>
              <div className="text-[11px] uppercase font-bold text-slate-400 dark:text-[#94A3B8]">
                {lang === 'en' ? 'Queued' : 'Na Fila'}
              </div>
              <div className="text-2xl font-display font-bold text-slate-900 dark:text-[#F8FAFC]">{queuedCount}</div>
            </div>
          </div>
          <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-4 flex items-center gap-3">
            <Activity className="w-7 h-7 text-lagos-cyan" />
            <div>
              <div className="text-[11px] uppercase font-bold text-slate-400 dark:text-[#94A3B8]">
                {lang === 'en' ? 'Processing' : 'Processando'}
              </div>
              <div className="text-2xl font-display font-bold text-lagos-navy dark:text-[#38BDF8]">{activeCount}</div>
            </div>
          </div>
          <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-4 flex items-center gap-3">
            <CheckCircle2 className="w-7 h-7 text-emerald-600" />
            <div>
              <div className="text-[11px] uppercase font-bold text-slate-400 dark:text-[#94A3B8]">
                {lang === 'en' ? 'Completed' : 'Concluídos'}
              </div>
              <div className="text-2xl font-display font-bold text-emerald-700 dark:text-emerald-400">{completedCount}</div>
            </div>
          </div>
          <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-4 flex items-center gap-3">
            <XCircle className="w-7 h-7 text-rose-600" />
            <div>
              <div className="text-[11px] uppercase font-bold text-slate-400 dark:text-[#94A3B8]">
                {lang === 'en' ? 'Failed' : 'Falhas'}
              </div>
              <div className="text-2xl font-display font-bold text-rose-700 dark:text-rose-400">{failedCount}</div>
            </div>
          </div>
        </div>

        {error && (
          <div className="bg-red-50 dark:bg-rose-950/50 border border-red-200 dark:border-rose-800 text-red-800 dark:text-rose-200 px-4 py-3 rounded-xl text-sm">
            {error}
          </div>
        )}

        <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-6 shadow-sm space-y-4">
          {loading ? (
            <div className="py-8 text-center text-sm text-slate-500 dark:text-[#94A3B8] flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> {lang === 'en' ? 'Loading queue...' : 'Carregando fila de produção...'}
            </div>
          ) : jobs.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <Film className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-sm text-slate-500 dark:text-[#94A3B8]">
                {lang === 'en' ? 'No render jobs queued for your clients yet.' : 'Nenhum trabalho de renderização enviado ainda.'}
              </p>
              <Link href="/producoes" className="text-xs font-bold text-lagos-navy dark:text-[#38BDF8] hover:underline">
                {lang === 'en' ? 'Go to Productions →' : 'Ir para Produções →'}
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {jobs.map((job) => (
                <div
                  key={job.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-[#2D3748] bg-slate-50/70 dark:bg-[#1E293B] space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-sm text-slate-900 dark:text-[#F8FAFC]">
                        {job.productionTitle}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-[#94A3B8]">
                        {job.projectName} · {job.referencePeriod} · {formatOutputFormat(job.outputFormat, lang)} (
                        {job.aspectRatio ?? '16:9'}) · {job.renderVersion === 'VERSION_B_PPT_AVATAR'
                          ? (lang === 'en' ? 'Version B (Avatar)' : 'Versão B (Avatar)')
                          : (lang === 'en' ? 'Version A (Slides + Voice)' : 'Versão A (Slides + Voz)')} · {formatVisualStyle(job.visualStyle, lang)}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span
                        className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                          job.status === 'COMPLETED'
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                            : job.status === 'FAILED'
                              ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300'
                              : 'bg-indigo-100 dark:bg-[#0F172A] text-lagos-navy dark:text-[#38BDF8]'
                        }`}
                      >
                        {formatStatus(job.status, lang)} ({job.progress}%)
                      </span>
                      <Link
                        href={`/projetos/${job.projectId}/producoes/${job.productionId}`}
                        className="text-xs font-bold text-lagos-navy dark:text-[#38BDF8] hover:underline"
                      >
                        {t.openStudio}
                      </Link>
                    </div>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-[#0F172A] overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        job.status === 'COMPLETED'
                          ? 'bg-emerald-600'
                          : job.status === 'FAILED'
                            ? 'bg-rose-600'
                            : 'bg-lagos-navy dark:bg-[#0EA5E9]'
                      }`}
                      style={{ width: `${job.progress}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-[#94A3B8]">
                    <span>{job.errorMessage || job.stageMessage}</span>
                    <span>{new Date(job.createdAt).toLocaleString(lang === 'en' ? 'en-US' : 'pt-BR')}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

      <SecurityFooter />
    </div>
  );
}
