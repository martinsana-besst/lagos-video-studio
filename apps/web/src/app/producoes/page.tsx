'use client';
/**
 * Central consolidada de produções entre todos os clientes autorizados ao usuário.
 * Permite filtrar por cliente, periodicidade, formato e status, além de excluir produções.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Film, Filter, FolderKanban, Plus, Trash2 } from 'lucide-react';
import { OUTPUT_FORMATS, PERIODICITIES } from '@lagos/shared';
import { apiFetch, ApiError } from '@/lib/api';
import { DeleteProductionModal } from '@/components/DeleteProductionModal';
import { SecurityFooter, TopNavbar, type CurrentUser } from '@/components/TopNavbar';
import { useLanguage } from '@/components/LanguageProvider';
import { formatOutputFormat, formatPeriodicity, formatStatus, formatVisualStyle } from '@/lib/i18n';

interface ProjectOption {
  id: string;
  name: string;
  slug: string;
  status: string;
}

interface ProductionRow {
  id: string;
  projectId: string;
  projectName: string;
  projectSlug: string;
  title: string;
  periodicity: string;
  outputFormat?: string;
  selectedStyle?: string;
  referencePeriod: string;
  status: string;
  updatedAt: string;
}

/**
 * Página de listagem e filtragem de produções do estúdio com resumo quantitativo por etapa.
 */
export default function ProductionsIndexPage() {
  const router = useRouter();
  const { lang, t } = useLanguage();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [productions, setProductions] = useState<ProductionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [filterProject, setFilterProject] = useState('ALL');
  const [filterPeriodicity, setFilterPeriodicity] = useState('ALL');
  const [filterFormat, setFilterFormat] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [deleteTarget, setDeleteTarget] = useState<ProductionRow | null>(null);

  /** Recarrega a lista de produções após exclusão ou alteração. */
  async function reloadProductions() {
    const prodsRes = await apiFetch<{ productions: ProductionRow[] }>('/api/dashboard/recent-productions?limit=100');
    setProductions(prodsRes.productions);
  }

  // Carrega usuário, lista de projetos e produções recentes na montagem da página
  useEffect(() => {
    async function load() {
      try {
        const me = await apiFetch<{ user: CurrentUser }>('/api/auth/me');
        setUser(me.user);
        const [projRes, prodsRes] = await Promise.all([
          apiFetch<{ projects: ProjectOption[] }>('/api/projects'),
          apiFetch<{ productions: ProductionRow[] }>('/api/dashboard/recent-productions?limit=100'),
        ]);
        setProjects(projRes.projects);
        setProductions(prodsRes.productions);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          router.push('/login');
          return;
        }
        setError(err instanceof ApiError ? err.message : 'Erro ao carregar produções');
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [router]);

  // Aplica os filtros combinados em memória sobre as produções carregadas
  const filtered = productions.filter((item) => {
    if (filterProject !== 'ALL' && item.projectId !== filterProject) return false;
    if (filterPeriodicity !== 'ALL' && item.periodicity !== filterPeriodicity) return false;
    if (filterFormat !== 'ALL' && (item.outputFormat ?? 'VIDEO') !== filterFormat) return false;
    if (filterStatus !== 'ALL' && item.status !== filterStatus) return false;
    return true;
  });

  // Contadores exibidos nos cards de resumo superior
  const statuses = Array.from(new Set(productions.map((p) => p.status)));
  const countPreview = productions.filter((p) => p.status === 'PREVIEW_READY').length;
  const countApproved = productions.filter((p) => p.status === 'FINAL_APPROVED').length;
  const countExported = productions.filter((p) => p.status === 'EXPORTED').length;

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">
        {lang === 'en' ? 'Loading productions hub...' : 'Carregando central de produções...'}
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-lagos-surface">
      <TopNavbar user={user} activeTab="producoes" />

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-bold text-lagos-navy dark:text-[#F8FAFC]">
              {lang === 'en' ? 'Productions Hub' : 'Central de Produções'}
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Acompanhe roteiros, renderizações, aprovações e entregas dos workspaces autorizados ao seu perfil.
            </p>
          </div>
          {projects.some((p) => p.status !== 'SETUP_PENDING') && (
            <Link
              href={`/projetos/${projects.find((p) => p.status !== 'SETUP_PENDING')?.id}`}
              className="px-4 py-2 rounded-xl bg-lagos-navy hover:bg-lagos-deep text-white text-sm font-semibold inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" /> Nova Produção
            </Link>
          )}
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-xl text-sm">
            {error}
          </div>
        )}

        {/* Resumo */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <div className="text-xs font-semibold text-slate-500">Total de Produções</div>
            <div className="text-2xl font-display font-bold text-lagos-navy mt-1">
              {productions.length}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <div className="text-xs font-semibold text-slate-500">Prontas para Preview</div>
            <div className="text-2xl font-display font-bold text-indigo-700 mt-1">
              {countPreview}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <div className="text-xs font-semibold text-slate-500">Aprovação Final OK</div>
            <div className="text-2xl font-display font-bold text-emerald-700 mt-1">
              {countApproved}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <div className="text-xs font-semibold text-slate-500">Exportadas (Drive)</div>
            <div className="text-2xl font-display font-bold text-lagos-cyan mt-1">
              {countExported}
            </div>
          </div>
        </div>

        {/* Filtros */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center gap-3">
          <span className="text-xs font-bold text-slate-500 inline-flex items-center gap-1.5 mr-2">
            <Filter className="w-3.5 h-3.5" /> Filtros:
          </span>
          <select
            value={filterProject}
            onChange={(e) => setFilterProject(e.target.value)}
            className="rounded-xl border border-slate-200 dark:border-[#2D3748] px-3 py-1.5 text-xs bg-white dark:bg-[#1E293B] dark:text-[#F8FAFC]"
          >
            <option value="ALL">{lang === 'en' ? `All Clients (${projects.length})` : `Todos os Clientes (${projects.length})`}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            value={filterPeriodicity}
            onChange={(e) => setFilterPeriodicity(e.target.value)}
            className="rounded-xl border border-slate-200 dark:border-[#2D3748] px-3 py-1.5 text-xs bg-white dark:bg-[#1E293B] dark:text-[#F8FAFC]"
          >
            <option value="ALL">{lang === 'en' ? 'All Periodicities' : 'Todas Periodicidades'}</option>
            {PERIODICITIES.map((p) => (
              <option key={p} value={p}>
                {formatPeriodicity(p, lang)}
              </option>
            ))}
          </select>
          <select
            value={filterFormat}
            onChange={(e) => setFilterFormat(e.target.value)}
            className="rounded-xl border border-slate-200 dark:border-[#2D3748] px-3 py-1.5 text-xs bg-white dark:bg-[#1E293B] dark:text-[#F8FAFC]"
          >
            <option value="ALL">{lang === 'en' ? 'All Formats' : 'Todos Formatos'}</option>
            {OUTPUT_FORMATS.map((f) => (
              <option key={f} value={f}>
                {formatOutputFormat(f, lang)}
              </option>
            ))}
          </select>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="rounded-xl border border-slate-200 dark:border-[#2D3748] px-3 py-1.5 text-xs bg-white dark:bg-[#1E293B] dark:text-[#F8FAFC]"
          >
            <option value="ALL">{lang === 'en' ? 'All Statuses' : 'Todos Status'}</option>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {formatStatus(s, lang)}
              </option>
            ))}
          </select>
        </div>

        {/* Tabela */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
          {filtered.length === 0 ? (
            <div className="text-center py-8 space-y-3">
              <Film className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm text-slate-500">
                Nenhuma produção encontrada com os filtros atuais.
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                {projects
                  .filter((p) => p.status !== 'SETUP_PENDING')
                  .map((p) => (
                    <Link
                      key={p.id}
                      href={`/projetos/${p.id}`}
                      className="px-3 py-1.5 rounded-lg bg-indigo-50 text-lagos-navy text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <FolderKanban className="w-3.5 h-3.5" /> Iniciar em {p.name}
                    </Link>
                  ))}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase text-slate-400 dark:text-[#94A3B8] border-b border-slate-100 dark:border-[#2D3748]">
                    <th className="pb-2.5">{t.colProduction}</th>
                    <th className="pb-2.5">{t.colClient}</th>
                    <th className="pb-2.5">{lang === 'en' ? 'Periodicity' : 'Periodicidade'}</th>
                    <th className="pb-2.5">{lang === 'en' ? 'Format / Style' : 'Formato / Estilo'}</th>
                    <th className="pb-2.5">{t.colPeriod}</th>
                    <th className="pb-2.5">{t.colStatus}</th>
                    <th className="pb-2.5 text-right">{lang === 'en' ? 'Studio' : 'Estúdio'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#2D3748]">
                  {filtered.map((item) => (
                    <tr key={item.id}>
                      <td className="py-3 font-semibold text-slate-900 dark:text-[#F8FAFC]">{item.title}</td>
                      <td className="py-3 text-slate-600 dark:text-[#CBD5E1]">
                        <Link
                          href={`/projetos/${item.projectId}`}
                          className="hover:text-lagos-navy dark:hover:text-[#38BDF8] hover:underline"
                        >
                          {item.projectName}
                        </Link>
                      </td>
                      <td className="py-3 text-xs text-slate-600 dark:text-[#CBD5E1]">{formatPeriodicity(item.periodicity, lang)}</td>
                      <td className="py-3 text-xs text-slate-600 dark:text-[#CBD5E1]">
                        {formatOutputFormat(item.outputFormat ?? 'VIDEO', lang)} · {formatVisualStyle(item.selectedStyle ?? 'INSTITUCIONAL', lang)}
                      </td>
                      <td className="py-3 text-xs text-slate-600 dark:text-[#CBD5E1]">{item.referencePeriod}</td>
                      <td className="py-3">
                        <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-[#1E293B] text-lagos-navy dark:text-[#38BDF8]">
                          {item.status === 'EXPORTED' && <CheckCircle2 className="w-3 h-3 text-emerald-600" />}
                          {formatStatus(item.status, lang)}
                        </span>
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex items-center gap-3">
                          <Link
                            href={`/projetos/${item.projectId}/producoes/${item.id}`}
                            className="text-xs font-bold text-lagos-navy dark:text-[#38BDF8] hover:underline"
                          >
                            {t.openStudio}
                          </Link>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(item)}
                            title={t.deleteVideo}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/70 text-[11px] font-semibold"
                          >
                            <Trash2 className="w-3 h-3" /> {t.deleteShort}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>

      <DeleteProductionModal
        open={Boolean(deleteTarget)}
        projectId={deleteTarget?.projectId ?? ''}
        productionId={deleteTarget?.id ?? ''}
        productionTitle={deleteTarget?.title ?? ''}
        onClose={() => setDeleteTarget(null)}
        onDeleted={reloadProductions}
      />

      <SecurityFooter />
    </div>
  );
}
