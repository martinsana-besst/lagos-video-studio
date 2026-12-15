'use client';
/**
 * Workspace individual do cliente/projeto.
 * Centraliza criação de novas produções, séries modulares de 5 vídeos, agendamentos
 * recorrentes, lotes multi-formato e painel de custos isolado do cliente.
 */

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, CalendarClock, Layers, Plus, Settings, Trash2 } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { CostDashboardCard } from '@/components/CostDashboardCard';
import { DeleteProductionModal } from '@/components/DeleteProductionModal';
import { SecurityFooter, TopNavbar, type CurrentUser } from '@/components/TopNavbar';
import { useLanguage } from '@/components/LanguageProvider';
import { formatOutputFormat, formatPeriodicity, formatStatus } from '@/lib/i18n';

const PERIODICITY_LABELS: Record<string, string> = {
  MONTHLY: 'Mensal',
  WEEKLY: 'Semanal (7 dias seg–dom)',
  QUARTERLY: 'Trimestral (3 meses)',
  DAILY: 'Diário',
  ON_DEMAND: 'Sob demanda',
};

/**
 * Página principal do workspace de um cliente específico.
 */
export default function ProjectDetailPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = use(params);
  const router = useRouter();
  const { lang, t } = useLanguage();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [project, setProject] = useState<{
    name: string;
    clientName: string;
    description: string;
    slug: string;
    status: string;
    pendingFieldsJson: string[];
  } | null>(null);
  const [config, setConfig] = useState<{
    enabledPeriodicities: string[];
    defaultPeriodicity: string;
    allowedFormats?: string[];
    defaultFormat?: string;
  } | null>(null);
  const [role, setRole] = useState<string>('');
  const [productions, setProductions] = useState<
    Array<{
      id: string;
      title: string;
      periodicity: string;
      outputFormat?: string;
      referencePeriod: string;
      status: string;
      updatedAt: string;
    }>
  >([]);
  const [schedules, setSchedules] = useState<
    Array<{
      id: string;
      name: string;
      periodicity: string;
      outputFormat: string;
      cronExpression: string;
      status: string;
    }>
  >([]);
  const [batches, setBatches] = useState<
    Array<{
      id: string;
      name: string;
      totalItems: number;
      status: string;
      itemsJson?: Array<{
        title: string;
        outputFormat: string;
        productionId?: string;
        status: string;
      }>;
    }>
  >([]);
  const [seriesPackages, setSeriesPackages] = useState<
    Array<{
      seriesGroupId: string;
      referencePeriod: string;
      periodicity: string;
      videos: Array<{ id: string; title: string; status: string; seriesSlot: number | null }>;
    }>
  >([]);
  const [title, setTitle] = useState('Relatório Mensal');
  const [periodicity, setPeriodicity] = useState('MONTHLY');
  const [outputFormat, setOutputFormat] = useState('VIDEO');
  const [referencePeriod, setReferencePeriod] = useState('Setembro 2026');
  const [periodStart, setPeriodStart] = useState('2026-09-01');
  const [batchName, setBatchName] = useState('');
  const [batchFormats, setBatchFormats] = useState<string[]>(['VIDEO', 'CAROUSEL']);
  const [schedForm, setSchedForm] = useState({ name: '', periodicity: 'WEEKLY', outputFormat: 'VIDEO', cronExpression: '0 8 * * 1' });
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Carrega dados do usuário, projeto, produções, agendamentos, lotes e séries modulares. */
  async function load() {
    try {
      const me = await apiFetch<{ user: CurrentUser }>('/api/auth/me');
      setUser(me.user);
      const [projRes, prodsRes, schedRes, batchRes, seriesRes] = await Promise.all([
        apiFetch<{
          project: {
            name: string;
            clientName: string;
            description: string;
            slug: string;
            status: string;
            pendingFieldsJson: string[];
          };
          config: {
            enabledPeriodicities: string[];
            defaultPeriodicity: string;
            allowedFormats?: string[];
            defaultFormat?: string;
          };
          role: string;
        }>(`/api/projects/${projectId}`),
        apiFetch<{
          productions: Array<{
            id: string;
            title: string;
            periodicity: string;
            outputFormat?: string;
            referencePeriod: string;
            status: string;
            updatedAt: string;
          }>;
        }>(`/api/projects/${projectId}/productions`),
        apiFetch<{ schedules: typeof schedules }>(`/api/projects/${projectId}/schedules`).catch(() => ({ schedules: [] })),
        apiFetch<{ batches: typeof batches }>(`/api/projects/${projectId}/batches`).catch(() => ({ batches: [] })),
        apiFetch<{ series: typeof seriesPackages }>(`/api/projects/${projectId}/series`).catch(() => ({ series: [] })),
      ]);
      setProject(projRes.project);
      setConfig(projRes.config);
      setRole(projRes.role);
      setProductions(prodsRes.productions);
      setSchedules(schedRes.schedules);
      setBatches(batchRes.batches);
      setSeriesPackages(seriesRes.series);
      if (projRes.config?.defaultFormat) {
        setOutputFormat(projRes.config.defaultFormat);
      }
      if (projRes.config?.allowedFormats && projRes.config.allowedFormats.length > 0) {
        setBatchFormats(projRes.config.allowedFormats.slice(0, 3));
      }
      if (projRes.config?.defaultPeriodicity) {
        setPeriodicity(projRes.config.defaultPeriodicity);
        setSchedForm((prev) => ({
          ...prev,
          periodicity: projRes.config.enabledPeriodicities[0] ?? 'MONTHLY',
          outputFormat: projRes.config.defaultFormat ?? 'VIDEO',
        }));
        setTitle(
          projRes.config.defaultPeriodicity === 'WEEKLY'
            ? `Semana ${projRes.project.name}`
            : `Relatório Mensal ${projRes.project.name}`,
        );
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.push('/login');
      } else if (err instanceof ApiError) {
        setError(err.message);
      }
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  /** Cria uma nova produção no projeto e redireciona diretamente para o fluxo em 4 passos. */
  async function handleCreateProduction(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ production: { id: string } }>(
        `/api/projects/${projectId}/productions`,
        {
          method: 'POST',
          body: JSON.stringify({
            title,
            periodicity,
            outputFormat,
            referencePeriod,
            periodStart: periodStart || undefined,
          }),
        },
      );
      router.push(`/projetos/${projectId}/producoes/${res.production.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao criar produção');
    } finally {
      setBusy(false);
    }
  }

  /** Dispara um lote multi-formato gerando produções para cada formato selecionado. */
  async function handleCreateBatch(e: React.FormEvent) {
    e.preventDefault();
    if (!batchName.trim() || batchFormats.length === 0) return;
    setError(null);
    try {
      await apiFetch(`/api/projects/${projectId}/batches`, {
        method: 'POST',
        body: JSON.stringify({
          name: batchName.trim(),
          items: batchFormats.map((fmt) => ({
            title: `${batchName.trim()} · ${fmt}`,
            periodicity,
            outputFormat: fmt,
            referencePeriod,
          })),
        }),
      });
      setBatchName('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao criar lote');
    }
  }

  /** Cadastra um agendamento recorrente (cron) por periodicidade e formato. */
  async function handleCreateSchedule(e: React.FormEvent) {
    e.preventDefault();
    if (!schedForm.name.trim()) return;
    setError(null);
    try {
      await apiFetch(`/api/projects/${projectId}/schedules`, {
        method: 'POST',
        body: JSON.stringify(schedForm),
      });
      setSchedForm({ name: '', periodicity: 'WEEKLY', outputFormat: 'VIDEO', cronExpression: '0 8 * * 1' });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao criar agendamento');
    }
  }

  /** Executa manualmente um agendamento recorrente imediatamente. */
  async function handleTriggerSchedule(scheduleId: string) {
    setError(null);
    try {
      await apiFetch(`/api/projects/${projectId}/schedules/${scheduleId}/trigger`, {
        method: 'POST',
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao executar agendamento');
    }
  }

  // Permissões derivadas do papel no projeto e papel global do usuário
  const canEdit = role === 'PROJECT_ADMIN' || role === 'ANALISTA' || user?.globalRole === 'ADMIN_LAGOS';
  const canDelete = canEdit || user?.globalRole === 'GESTAO_PROJETOS';
  const enabledPeriodicities = config?.enabledPeriodicities ?? ['MONTHLY'];
  const allowedFormats = config?.allowedFormats ?? ['VIDEO'];

  return (
    <div className="min-h-screen flex flex-col bg-lagos-surface">
      <TopNavbar user={user} projectRoleLabel={role} />

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-lagos-navy"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Voltar aos contextos
            </Link>
            <h1 className="font-display text-3xl font-bold text-lagos-navy">
              {project?.name || 'Projeto'}
            </h1>
            <p className="text-sm text-slate-500">{project?.description}</p>
          </div>

          <Link
            href={`/projetos/${projectId}/configuracoes`}
            className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 flex items-center gap-2"
          >
            <Settings className="w-4 h-4" /> Configurações e Planilhas
          </Link>
        </div>

        {project?.status === 'SETUP_PENDING' && (
          <div className="bg-amber-50 border border-amber-200 text-amber-900 px-4 py-3 rounded-xl text-sm flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong>Projeto com campos &quot;A definir&quot;:</strong>{' '}
              {(project.pendingFieldsJson ?? []).join(', ')}. Complete e ative o projeto antes de iniciar produções.
            </div>
            <Link
              href={`/projetos/${projectId}/configuracoes`}
              className="px-3 py-1 rounded-lg bg-amber-600 text-white text-xs font-semibold"
            >
              Configurar agora →
            </Link>
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-xl text-sm">
            {error}
          </div>
        )}

        {canEdit && (
          <form
            onSubmit={handleCreateProduction}
            className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
          >
            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-slate-600 dark:text-[#94A3B8] mb-1">
                {lang === 'en' ? 'Periodicity' : 'Periodicidade'}
              </label>
              <select
                value={periodicity}
                onChange={(e) => setPeriodicity(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-[#2D3748] px-3 py-2 text-sm bg-white dark:bg-[#1E293B] dark:text-[#F8FAFC]"
              >
                {enabledPeriodicities.map((p) => {
                  const isMain = p === config?.defaultPeriodicity;
                  const tag = isMain
                    ? (lang === 'en' ? ' (Main Delivery)' : ' (Entrega Principal)')
                    : p === 'WEEKLY' && config?.defaultPeriodicity === 'MONTHLY'
                      ? (lang === 'en' ? ' (2nd Delivery)' : ' (2ª Entrega)')
                      : '';
                  return (
                    <option key={p} value={p}>
                      {formatPeriodicity(p, lang) + tag}
                    </option>
                  );
                })}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 dark:text-[#94A3B8] mb-1">
                {lang === 'en' ? 'Format' : 'Formato'}
              </label>
              <select
                value={outputFormat}
                onChange={(e) => setOutputFormat(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-[#2D3748] px-3 py-2 text-sm bg-white dark:bg-[#1E293B] dark:text-[#F8FAFC]"
              >
                {allowedFormats.map((fmt) => (
                  <option key={fmt} value={fmt}>
                    {formatOutputFormat(fmt, lang)}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Título da Produção
              </label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Período
              </label>
              <input
                required
                value={referencePeriod}
                onChange={(e) => setReferencePeriod(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="md:col-span-1">
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Início
              </label>
              <input
                type="date"
                value={periodStart}
                onChange={(e) => setPeriodStart(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-2 py-2 text-xs"
              />
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={busy}
                className="w-full px-4 py-2.5 rounded-xl bg-lagos-navy hover:bg-lagos-deep text-white text-sm font-semibold flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                {busy ? 'Criando...' : 'Nova Produção'}
              </button>
            </div>
          </form>
        )}

        {seriesPackages.length > 0 && (
          <div className="bg-white rounded-2xl border border-indigo-200 p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display font-bold text-lg text-lagos-navy">
                  {lang === 'en' ? 'Modular 5-Video Series' : 'Séries Modulares de 5 Vídeos'}
                </h2>
                <p className="text-xs text-slate-500">
                  Pacote executivo com 1 vídeo de Resumo Geral e 4 vídeos temáticos de aprofundamento.
                </p>
              </div>
            </div>
            <div className="space-y-3">
              {seriesPackages.map((sp) => (
                <div
                  key={sp.seriesGroupId}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <div className="font-semibold text-sm text-lagos-navy">
                      {lang === 'en' ? 'Series' : 'Série'} {formatPeriodicity(sp.periodicity, lang)} · {sp.referencePeriod}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {sp.videos.length} vídeos no pacote ({sp.videos.map((v) => v.status).join(' · ')})
                    </div>
                  </div>
                  <Link
                    href={`/projetos/${projectId}/series/${sp.seriesGroupId}`}
                    className="px-4 py-2 rounded-xl bg-lagos-navy hover:bg-lagos-deep text-white text-xs font-semibold"
                  >
                    Abrir Painel da Série (5 Vídeos) →
                  </Link>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
          <h2 className="font-display font-bold text-lg text-lagos-navy">
            Produções do Projeto
          </h2>
          {productions.length === 0 ? (
            <p className="text-sm text-slate-500">
              Nenhuma produção iniciada ainda neste projeto.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {productions.map((prod) => (
                <div
                  key={prod.id}
                  className="py-3.5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <div className="font-semibold text-slate-900">{prod.title}</div>
                    <div className="text-xs text-slate-500">
                      {formatPeriodicity(prod.periodicity, lang)} ·{' '}
                      {formatOutputFormat(prod.outputFormat ?? 'VIDEO', lang)} · {prod.referencePeriod} · {lang === 'en' ? 'Updated at' : 'Atualizado em'}{' '}
                      {new Date(prod.updatedAt).toLocaleString('pt-BR')}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-[#1E293B] text-lagos-navy dark:text-[#38BDF8]">
                      {formatStatus(prod.status, lang)}
                    </span>
                    <Link
                      href={`/projetos/${projectId}/producoes/${prod.id}`}
                      className="px-3.5 py-1.5 rounded-lg bg-lagos-navy text-white text-xs font-semibold"
                    >
                      {lang === 'en' ? 'Open Flow →' : 'Abrir Fluxo →'}
                    </Link>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ id: prod.id, title: prod.title })}
                        title={t.deleteVideo}
                        className="px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-950/70 text-rose-700 dark:text-rose-300 text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> {t.deleteVideo}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
            <div className="font-display font-bold text-sm text-lagos-navy flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-lagos-cyan" />
              Agendamentos por Periodicidade
            </div>
            {schedules.map((s) => (
              <div key={s.id} className="flex items-center justify-between text-xs bg-slate-50 p-2.5 rounded-xl">
                <span>
                  <strong>{s.name}</strong> ({formatPeriodicity(s.periodicity, lang)} · {formatOutputFormat(s.outputFormat, lang)} · {s.cronExpression})
                </span>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => handleTriggerSchedule(s.id)}
                    className="px-2.5 py-1 rounded bg-lagos-navy text-white font-semibold"
                  >
                    Executar Agora
                  </button>
                )}
              </div>
            ))}
            {canEdit && (
              <form onSubmit={handleCreateSchedule} className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2">
                <input
                  required
                  placeholder="Nome do agendamento"
                  value={schedForm.name}
                  onChange={(e) => setSchedForm({ ...schedForm, name: e.target.value })}
                  className="sm:col-span-4 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                />
                <select
                  value={schedForm.periodicity}
                  onChange={(e) => setSchedForm({ ...schedForm, periodicity: e.target.value })}
                  className="sm:col-span-3 rounded-lg border border-slate-200 px-2 py-1.5 text-xs bg-white"
                >
                  {enabledPeriodicities.map((p) => (
                    <option key={p} value={p}>
                      {formatPeriodicity(p, lang)}
                    </option>
                  ))}
                </select>
                <select
                  value={schedForm.outputFormat}
                  onChange={(e) => setSchedForm({ ...schedForm, outputFormat: e.target.value })}
                  className="sm:col-span-2 rounded-lg border border-slate-200 dark:border-[#2D3748] px-2 py-1.5 text-xs bg-white dark:bg-[#1E293B] dark:text-[#F8FAFC]"
                >
                  {allowedFormats.map((f) => (
                    <option key={f} value={f}>
                      {formatOutputFormat(f, lang)}
                    </option>
                  ))}
                </select>
                <input
                  value={schedForm.cronExpression}
                  onChange={(e) => setSchedForm({ ...schedForm, cronExpression: e.target.value })}
                  className="sm:col-span-2 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-mono"
                />
                <button
                  type="submit"
                  className="sm:col-span-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 text-lagos-navy text-xs font-semibold"
                >
                  +
                </button>
              </form>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
            <div className="font-display font-bold text-sm text-lagos-navy flex items-center gap-2">
              <Layers className="w-4 h-4 text-lagos-cyan" />
              Produção em Lote (Multi-formato)
            </div>
            {batches.map((b) => (
              <div key={b.id} className="text-xs bg-slate-50 p-2.5 rounded-xl space-y-1.5">
                <div className="flex justify-between">
                  <span>
                    <strong>{b.name}</strong> ({b.totalItems} itens)
                  </span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">{formatStatus(b.status, lang)}</span>
                </div>
                {b.itemsJson && b.itemsJson.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {b.itemsJson.map((item, idx) =>
                      item.productionId ? (
                        <Link
                          key={idx}
                          href={`/projetos/${projectId}/producoes/${item.productionId}`}
                          className="px-2 py-0.5 rounded bg-white border border-slate-200 text-lagos-navy hover:bg-indigo-50 font-semibold"
                        >
                          {formatOutputFormat(item.outputFormat, lang)} →
                        </Link>
                      ) : null,
                    )}
                  </div>
                )}
              </div>
            ))}
            {canEdit && (
              <form onSubmit={handleCreateBatch} className="space-y-2 pt-2">
                <div className="flex flex-wrap gap-3 text-xs">
                  {allowedFormats.map((fmt) => (
                    <label key={fmt} className="inline-flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={batchFormats.includes(fmt)}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? [...batchFormats, fmt]
                            : batchFormats.filter((x) => x !== fmt);
                          if (next.length > 0) setBatchFormats(next);
                        }}
                      />
                      {formatOutputFormat(fmt, lang)}
                    </label>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    required
                    placeholder="Nome do lote (ex: Pacote Outubro)"
                    value={batchName}
                    onChange={(e) => setBatchName(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-lg bg-lagos-navy text-white text-xs font-semibold"
                  >
                    Disparar Lote
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>

        <CostDashboardCard projectId={projectId} />
      </main>

      <DeleteProductionModal
        open={Boolean(deleteTarget)}
        projectId={projectId}
        productionId={deleteTarget?.id ?? ''}
        productionTitle={deleteTarget?.title ?? ''}
        onClose={() => setDeleteTarget(null)}
        onDeleted={load}
      />

      <SecurityFooter />
    </div>
  );
}
