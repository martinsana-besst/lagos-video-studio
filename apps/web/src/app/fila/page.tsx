'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Activity, CheckCircle2, Clock, Film, Loader2, RefreshCw, XCircle } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { SecurityFooter, TopNavbar, type CurrentUser } from '@/components/TopNavbar';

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

export default function RenderQueuePage() {
  const router = useRouter();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [jobs, setJobs] = useState<QueueJobRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  const hasActive = jobs.some((j) =>
    ['QUEUED', 'GENERATING_AUDIO', 'RENDERING_VIDEO', 'MIXING_FFMPEG'].includes(j.status),
  );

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
    <div className="min-h-screen flex flex-col bg-lagos-surface">
      <TopNavbar user={user} activeTab="fila" />

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-bold text-lagos-navy">
              Fila de Produção Global (RF-O05)
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Acompanhamento em tempo real de áudios TTS, renderizações Remotion MP4 e saídas multi-formato nos contextos autorizados.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadQueue()}
            className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-lagos-navy inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${hasActive ? 'animate-spin' : ''}`} />
            Atualizar Fila
          </button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3">
            <Clock className="w-7 h-7 text-slate-400" />
            <div>
              <div className="text-[11px] uppercase font-bold text-slate-400">Na Fila</div>
              <div className="text-2xl font-display font-bold text-slate-900">{queuedCount}</div>
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3">
            <Activity className="w-7 h-7 text-lagos-cyan" />
            <div>
              <div className="text-[11px] uppercase font-bold text-slate-400">Processando</div>
              <div className="text-2xl font-display font-bold text-lagos-navy">{activeCount}</div>
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3">
            <CheckCircle2 className="w-7 h-7 text-emerald-600" />
            <div>
              <div className="text-[11px] uppercase font-bold text-slate-400">Concluídos</div>
              <div className="text-2xl font-display font-bold text-emerald-700">{completedCount}</div>
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3">
            <XCircle className="w-7 h-7 text-rose-600" />
            <div>
              <div className="text-[11px] uppercase font-bold text-slate-400">Falhas</div>
              <div className="text-2xl font-display font-bold text-rose-700">{failedCount}</div>
            </div>
          </div>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-xl text-sm">
            {error}
          </div>
        )}

        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
          {loading ? (
            <div className="py-8 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Carregando fila de produção...
            </div>
          ) : jobs.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <Film className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm text-slate-500">
                Nenhum job de renderização enviado ainda nos seus contextos.
              </p>
              <Link href="/producoes" className="text-xs font-bold text-lagos-navy hover:underline">
                Ir para Produções →
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {jobs.map((job) => (
                <div
                  key={job.id}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-sm text-slate-900">
                        {job.productionTitle}
                      </div>
                      <div className="text-xs text-slate-500">
                        {job.projectName} · {job.referencePeriod} · {job.outputFormat} (
                        {job.aspectRatio ?? '16:9'}) · {job.renderVersion === 'VERSION_B_PPT_AVATAR' ? 'Versão B (Avatar)' : 'Versão A (PPT + Voz)'} · {job.visualStyle}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span
                        className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                          job.status === 'COMPLETED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : job.status === 'FAILED'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-indigo-100 text-lagos-navy'
                        }`}
                      >
                        {job.status} ({job.progress}%)
                      </span>
                      <Link
                        href={`/projetos/${job.projectId}/producoes/${job.productionId}`}
                        className="text-xs font-bold text-lagos-navy hover:underline"
                      >
                        Abrir Estúdio →
                      </Link>
                    </div>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        job.status === 'COMPLETED'
                          ? 'bg-emerald-600'
                          : job.status === 'FAILED'
                            ? 'bg-rose-600'
                            : 'bg-lagos-navy'
                      }`}
                      style={{ width: `${job.progress}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>{job.errorMessage || job.stageMessage}</span>
                    <span>{new Date(job.createdAt).toLocaleString('pt-BR')}</span>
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
