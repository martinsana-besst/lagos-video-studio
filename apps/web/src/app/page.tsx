'use client';
/**
 * Página inicial do Estúdio Lagos (seleção de cliente / workspace autorizado).
 * Carrega o usuário autenticado, os workspaces permitidos e as produções recentes.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Building2, Plus, Settings } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { SecurityFooter, TopNavbar, type CurrentUser } from '@/components/TopNavbar';
import { useLanguage } from '@/components/LanguageProvider';
import { formatCategoryLabel, formatOutputFormat, formatRole, formatStatus } from '@/lib/i18n';

interface ProjectItem {
  id: string;
  slug: string;
  name: string;
  clientName: string;
  categoryLabel: string;
  description: string;
  isInternal: boolean;
  status: string;
  pendingFieldsJson?: string[];
  role: string;
  config: {
    defaultAspectRatio: string;
    defaultPeriodicity: string;
    defaultFormat?: string;
    allowedFormats?: string[];
  } | null;
}

interface RecentProduction {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  referencePeriod: string;
  status: string;
  updatedAt: string;
}

/**
 * Tela principal com grade de workspaces de clientes e tabela de últimas produções.
 */
export default function HomePage() {
  const router = useRouter();
  const { lang, t } = useLanguage();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [recent, setRecent] = useState<RecentProduction[]>([]);
  const [loading, setLoading] = useState(true);

  // Valida sessão ativa e busca workspaces e produções recentes em paralelo
  useEffect(() => {
    async function load() {
      try {
        const me = await apiFetch<{ user: CurrentUser }>('/api/auth/me');
        setUser(me.user);
        const [projRes, recentRes] = await Promise.all([
          apiFetch<{ projects: ProjectItem[] }>('/api/projects'),
          apiFetch<{ productions: RecentProduction[] }>('/api/dashboard/recent-productions'),
        ]);
        setProjects(projRes.projects);
        setRecent(recentRes.productions);
      } catch (err) {
        // Redireciona para o login caso o token esteja ausente ou expirado
        if (err instanceof ApiError && err.status === 401) {
          router.push('/login');
          return;
        }
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [router]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500 dark:text-[#94A3B8] dark:bg-[#090D16]">
        {t.loadingClients}
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-lagos-surface dark:bg-[#090D16]">
      <TopNavbar user={user} activeTab="contextos" />

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-10 space-y-10">
        <section className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="font-display text-3xl font-bold text-lagos-navy dark:text-[#F8FAFC]">
                {t.homeTitle}
              </h1>
              <p className="text-sm text-slate-500 dark:text-[#94A3B8] mt-1">
                {t.homeSubtitle}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs font-semibold text-slate-500 dark:text-[#94A3B8]">
                {String(projects.length).padStart(2, '0')} {t.availableClientsSuffix}
              </span>
              {user?.globalRole === 'ADMIN_LAGOS' && (
                <Link
                  href="/admin"
                  className="px-3.5 py-2 rounded-xl bg-lagos-navy hover:bg-lagos-deep text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> {t.newClientAdmin}
                </Link>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {projects.map((proj) => (
              <div
                key={proj.id}
                className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] hover:border-lagos-navy dark:hover:border-[#0EA5E9] p-6 shadow-sm flex flex-col justify-between transition-all"
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="w-10 h-10 rounded-xl bg-lagos-navy text-white flex items-center justify-center">
                      <Building2 className="w-5 h-5" />
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      {proj.status === 'SETUP_PENDING' && (
                        <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300">
                          {t.pendingSetupBadge}
                        </span>
                      )}
                      {proj.isInternal && (
                        <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300">
                          {t.internalBadge}
                        </span>
                      )}
                      <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-md bg-slate-100 dark:bg-[#1E293B] text-slate-700 dark:text-[#CBD5E1]">
                        {proj.config?.defaultAspectRatio || '16:9'}
                      </span>
                      <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-md bg-indigo-50 dark:bg-[#1E293B] text-lagos-navy dark:text-[#38BDF8]">
                        {formatRole(proj.role, lang)}
                      </span>
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-[#94A3B8]">
                      {formatCategoryLabel(proj.categoryLabel, lang)}
                    </div>
                    <h2 className="font-display text-2xl font-bold text-lagos-navy dark:text-[#F8FAFC] mt-0.5">
                      {proj.name}
                    </h2>
                    <p className="text-sm text-slate-500 dark:text-[#94A3B8] mt-1">{proj.description}</p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {(proj.config?.allowedFormats ?? ['VIDEO']).map((fmt) => (
                        <span
                          key={fmt}
                          className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-[#1E293B] text-slate-600 dark:text-[#CBD5E1]"
                        >
                          {formatOutputFormat(fmt, lang)}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="pt-6 mt-6 border-t border-slate-100 dark:border-[#2D3748] flex items-center justify-between">
                  <Link
                    href={`/projetos/${proj.id}`}
                    className="inline-flex items-center gap-2 text-sm font-bold text-lagos-navy dark:text-[#38BDF8] hover:underline"
                  >
                    {t.openWorkspace} <ArrowRight className="w-4 h-4" />
                  </Link>
                  <Link
                    href={`/projetos/${proj.id}/configuracoes`}
                    title={t.projectSettingsTitle}
                    className="p-2 rounded-lg text-slate-400 dark:text-[#94A3B8] hover:text-lagos-navy dark:hover:text-[#F8FAFC] hover:bg-slate-50 dark:hover:bg-[#1E293B]"
                  >
                    <Settings className="w-4 h-4" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-lagos-navy dark:text-[#F8FAFC]">
              {t.recentProductions}
            </h2>
            <Link
              href="/producoes"
              className="text-xs font-bold text-lagos-navy dark:text-[#38BDF8] hover:underline"
            >
              {t.viewAllProductions}
            </Link>
          </div>

          {recent.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-[#94A3B8]">
              {t.noProductionsYet}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase text-slate-400 dark:text-[#94A3B8] border-b border-slate-100 dark:border-[#2D3748]">
                    <th className="pb-2.5">{t.colProduction}</th>
                    <th className="pb-2.5">{t.colClient}</th>
                    <th className="pb-2.5">{t.colPeriod}</th>
                    <th className="pb-2.5">{t.colUpdatedAt}</th>
                    <th className="pb-2.5">{t.colStatus}</th>
                    <th className="pb-2.5 text-right">{t.colAction}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#2D3748]">
                  {recent.map((item) => (
                    <tr key={item.id}>
                      <td className="py-3 font-semibold text-slate-900 dark:text-[#F8FAFC]">{item.title}</td>
                      <td className="py-3 text-slate-600 dark:text-[#CBD5E1]">{item.projectName}</td>
                      <td className="py-3 text-slate-600 dark:text-[#CBD5E1]">{item.referencePeriod}</td>
                      <td className="py-3 text-slate-500 dark:text-[#94A3B8]">
                        {new Date(item.updatedAt).toLocaleString(lang === 'en' ? 'en-US' : 'pt-BR')}
                      </td>
                      <td className="py-3">
                        <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-[#1E293B] text-lagos-navy dark:text-[#38BDF8]">
                          {formatStatus(item.status, lang)}
                        </span>
                      </td>
                      <td className="py-3 text-right">
                        <Link
                          href={`/projetos/${item.projectId}/producoes/${item.id}`}
                          className="text-xs font-bold text-lagos-navy dark:text-[#38BDF8] hover:underline"
                        >
                          {t.open} →
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      <SecurityFooter />
    </div>
  );
}
