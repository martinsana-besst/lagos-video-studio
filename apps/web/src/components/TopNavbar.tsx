'use client';
/**
 * Barra de navegação superior e rodapé de segurança do Estúdio Lagos.
 * Controla navegação principal, troca rápida de perfil de equipe, alternância de idioma (PT/EN)
 * e alternância de tema claro/escuro.
 */

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Lock, LogOut, Moon, ShieldCheck, Sun, UserCircle2 } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { formatRole } from '@/lib/i18n';
import { useLanguage } from './LanguageProvider';
import { useTheme } from './ThemeProvider';

/** Dados básicos do usuário autenticado exibidos no cabeçalho. */
export interface CurrentUser {
  userId: string;
  name: string;
  email: string;
  globalRole: string;
}

const DEV_SWITCH_PROFILES = [
  { label: 'Wanessa · Análise de Dados (Admin)', email: 'wanessa@lagos.studio' },
  { label: 'Irma · Liderança (Admin)', email: 'irma@lagos.studio' },
  { label: 'Bárbara · Liderança (Admin)', email: 'barbara@lagos.studio' },
  { label: 'Larissa · Gestão de Projetos (Admin)', email: 'larissa@lagos.studio' },
  { label: 'Ananda · Gestão de Projetos (Admin)', email: 'ananda@lagos.studio' },
  { label: 'Ítalo · Gestão de Projetos', email: 'italo@lagos.studio' },
  { label: 'Ana · Ciência de Dados (Analista)', email: 'ana@lagos.studio' },
  { label: 'Gustavo · Ciência de Dados (Analista)', email: 'gustavo@lagos.studio' },
  { label: 'Daniel Crespo · Ciência de Dados (Analista)', email: 'daniel.crespo@lagos.studio' },
  { label: 'Hellen · Análise de Dados (Analista)', email: 'hellen@lagos.studio' },
  { label: 'Jéssica · Análise de Dados (Analista)', email: 'jessica@lagos.studio' },
  { label: 'James · Análise de Dados (Analista)', email: 'james@lagos.studio' },
  { label: 'Ellen Alfredo · Análise de Dados (Analista)', email: 'ellen.alfredo@lagos.studio' },
];

interface TopNavbarProps {
  user: CurrentUser | null;
  activeTab?: 'contextos' | 'producoes' | 'fila' | 'admin';
  projectRoleLabel?: string;
}

/**
 * Barra de navegação principal exibida no topo das páginas autenticadas.
 */
export function TopNavbar({ user, activeTab = 'contextos', projectRoleLabel }: TopNavbarProps) {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const { lang, setLang, t } = useLanguage();
  const [switching, setSwitching] = useState(false);

  /** Encerra a sessão na API e redireciona para a tela de login. */
  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
  }

  /** Realiza troca rápida de perfil de usuário (útil para validação de papéis e permissões). */
  async function handleSwitchProfile(email: string) {
    if (!email || switching) return;
    setSwitching(true);
    try {
      await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password: 'Senha@123' }),
      });
      // Recarrega na raiz para limpar estados em memória do workspace anterior
      window.location.href = '/';
    } catch {
      setSwitching(false);
    }
  }

  // Prioriza o papel específico do projeto quando informado; caso contrário usa o papel global
  const humanRole = formatRole(projectRoleLabel || user?.globalRole || 'ANALISTA', lang);

  return (
    <header className="bg-gradient-to-r from-[#111B73] to-[#17258F] text-white border-b border-white/10 shadow-sm">
      <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Link
            href="/"
            className="bg-white text-lagos-navy px-3.5 py-1.5 rounded-lg font-display font-extrabold text-lg tracking-wider flex items-center gap-1 shadow-sm"
          >
            <span>LAG</span>
            <span className="w-3.5 h-3.5 rounded-full border-[3px] border-lagos-cyan inline-block" />
            <span>S</span>
          </Link>
          <div className="hidden sm:block">
            <div className="text-sm font-semibold leading-tight">{t.studioTitle}</div>
            <div className="text-[10px] tracking-[0.14em] uppercase text-white/65">
              {t.brandSubtitle}
            </div>
          </div>
        </div>

        <nav className="flex items-center gap-4 text-sm">
          <Link
            href="/"
            className={`transition-colors ${
              activeTab === 'contextos' ? 'text-white font-semibold' : 'text-white/70 hover:text-white'
            }`}
          >
            {t.navClients}
          </Link>
          <Link
            href="/producoes"
            className={`transition-colors ${
              activeTab === 'producoes' ? 'text-white font-semibold' : 'text-white/70 hover:text-white'
            }`}
          >
            {t.navProductions}
          </Link>
          <Link
            href="/fila"
            className={`transition-colors ${
              activeTab === 'fila' ? 'text-lagos-cyan font-semibold' : 'text-white/70 hover:text-white'
            }`}
          >
            {t.navQueue}
          </Link>
          {user && (user.globalRole === 'ADMIN_LAGOS' || user.globalRole === 'GESTAO_PROJETOS') && (
            <Link
              href="/admin"
              className={`flex items-center gap-1.5 transition-colors ${
                activeTab === 'admin' ? 'text-lagos-cyan font-semibold' : 'text-white/70 hover:text-white'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              {t.navAdmin}
            </Link>
          )}

          <div className="flex items-center gap-2 pl-3 border-l border-white/15">
            {/* Seletor rápido de idioma PT | EN */}
            <div
              className="inline-flex items-center rounded-lg bg-white/10 border border-white/15 p-0.5 text-[11px] font-bold"
              role="group"
              aria-label="Idioma / Language"
            >
              <button
                type="button"
                onClick={() => setLang('pt')}
                className={`px-2 py-1 rounded-md transition-colors ${
                  lang === 'pt' ? 'bg-white text-lagos-navy' : 'text-white/75 hover:text-white'
                }`}
              >
                PT
              </button>
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`px-2 py-1 rounded-md transition-colors ${
                  lang === 'en' ? 'bg-white text-lagos-navy' : 'text-white/75 hover:text-white'
                }`}
              >
                EN
              </button>
            </div>

            {/* Alternador Claro / Escuro */}
            <button
              type="button"
              onClick={toggleTheme}
              title={theme === 'dark' ? t.lightMode : t.darkMode}
              aria-label={theme === 'dark' ? t.lightMode : t.darkMode}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white transition-colors"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-300" />
                  <span className="hidden lg:inline">{t.lightMode}</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-lagos-cyan" />
                  <span className="hidden lg:inline">{t.darkMode}</span>
                </>
              )}
            </button>

            {user && (
              <div className="flex items-center gap-2.5 ml-1">
                <select
                  aria-label={t.switchProfile}
                  title={t.switchProfile}
                  disabled={switching}
                  value={DEV_SWITCH_PROFILES.some((p) => p.email === user.email) ? user.email : ''}
                  onChange={(e) => void handleSwitchProfile(e.target.value)}
                  className="hidden xl:block rounded-lg bg-white/10 border border-white/15 px-2.5 py-1 text-xs text-white focus:outline-none"
                >
                  <option value="" disabled className="text-slate-900">
                    {t.switchProfile}...
                  </option>
                  {DEV_SWITCH_PROFILES.map((p) => (
                    <option key={p.email} value={p.email} className="text-slate-900">
                      {p.label}
                    </option>
                  ))}
                </select>

                <div className="flex items-center gap-2">
                  <UserCircle2 className="w-5 h-5 text-lagos-cyan" />
                  <div className="leading-tight text-right">
                    <div className="text-xs font-semibold">{user.name}</div>
                    <div className="text-[11px] text-white/70">{humanRole}</div>
                  </div>
                </div>
                <button
                  onClick={handleLogout}
                  title={t.logout}
                  className="p-1.5 rounded-md hover:bg-white/10 text-white/75 hover:text-white transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </nav>
      </div>
    </header>
  );
}

/**
 * Rodapé institucional reforçando o isolamento de dados por cliente.
 */
export function SecurityFooter() {
  const { t } = useLanguage();
  return (
    <footer className="mt-auto border-t border-slate-200 bg-white dark:border-[#2D3748] dark:bg-[#111827]">
      <div className="max-w-7xl mx-auto px-6 py-3 flex items-center justify-between text-xs text-slate-500 dark:text-[#94A3B8]">
        <span className="flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5 text-lagos-navy dark:text-lagos-cyan" />
          {t.footerSecurity}
        </span>
        <span>{t.footerBrand}</span>
      </div>
    </footer>
  );
}
