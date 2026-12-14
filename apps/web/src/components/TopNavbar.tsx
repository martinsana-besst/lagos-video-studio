'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Lock, LogOut, ShieldCheck, UserCircle2 } from 'lucide-react';
import { apiFetch } from '@/lib/api';

export interface CurrentUser {
  userId: string;
  name: string;
  email: string;
  globalRole: string;
}

const DEV_SWITCH_PROFILES = [
  { label: 'Ana · Admin Lagos (6 Contextos)', email: 'admin@lagos.studio' },
  { label: 'Wanessa · Gestão de Projetos', email: 'gestao@lagos.studio' },
  { label: 'Mariana · Analista FEBRABAN', email: 'mariana.analista@lagos.studio' },
  { label: 'Roberto · Aprovador FEBRABAN', email: 'roberto.aprovador@lagos.studio' },
  { label: 'Cliente FEBRABAN · Visualização', email: 'cliente.febraban@lagos.studio' },
  { label: 'Carla · Analista Sergipe', email: 'sergipe.analista@lagos.studio' },
  { label: 'João · Aprovador Sergipe', email: 'sergipe.aprovador@lagos.studio' },
  { label: 'Lucas · Analista Lagos Interno', email: 'lucas.interno@lagos.studio' },
];

interface TopNavbarProps {
  user: CurrentUser | null;
  activeTab?: 'contextos' | 'producoes' | 'fila' | 'admin';
  projectRoleLabel?: string;
}

export function TopNavbar({ user, activeTab = 'contextos', projectRoleLabel }: TopNavbarProps) {
  const router = useRouter();
  const [switching, setSwitching] = useState(false);

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
  }

  async function handleSwitchProfile(email: string) {
    if (!email || switching) return;
    setSwitching(true);
    try {
      await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password: 'Senha@123' }),
      });
      window.location.href = '/';
    } catch {
      setSwitching(false);
    }
  }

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
            <div className="text-sm font-semibold leading-tight">
              Estúdio de Vídeos Automatizados
            </div>
            <div className="text-[10px] tracking-[0.14em] uppercase text-white/65">
              LAGOS DATA INTELLIGENCE
            </div>
          </div>
        </div>

        <nav className="flex items-center gap-5 text-sm">
          <Link
            href="/"
            className={`transition-colors ${
              activeTab === 'contextos' ? 'text-white font-semibold' : 'text-white/70 hover:text-white'
            }`}
          >
            Contextos
          </Link>
          <Link
            href="/producoes"
            className={`transition-colors ${
              activeTab === 'producoes' ? 'text-white font-semibold' : 'text-white/70 hover:text-white'
            }`}
          >
            Produções
          </Link>
          <Link
            href="/fila"
            className={`transition-colors ${
              activeTab === 'fila' ? 'text-lagos-cyan font-semibold' : 'text-white/70 hover:text-white'
            }`}
          >
            Fila de Produção
          </Link>
          {user && (user.globalRole === 'ADMIN_LAGOS' || user.globalRole === 'GESTAO_PROJETOS') && (
            <Link
              href="/admin"
              className={`flex items-center gap-1.5 transition-colors ${
                activeTab === 'admin' ? 'text-lagos-cyan font-semibold' : 'text-white/70 hover:text-white'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              Admin &amp; Drive
            </Link>
          )}
          {user && (
            <div className="flex items-center gap-3 pl-4 border-l border-white/15">
              <select
                aria-label="Trocar Perfil (Dev)"
                title="Trocar Perfil de Teste (Seed)"
                disabled={switching}
                value={DEV_SWITCH_PROFILES.some((p) => p.email === user.email) ? user.email : ''}
                onChange={(e) => void handleSwitchProfile(e.target.value)}
                className="hidden md:block rounded-lg bg-white/10 border border-white/15 px-2.5 py-1 text-xs text-white focus:outline-none"
              >
                <option value="" disabled className="text-slate-900">
                  Trocar perfil...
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
                  <div className="text-[11px] text-white/70">
                    {projectRoleLabel || user.globalRole}
                  </div>
                </div>
              </div>
              <button
                onClick={handleLogout}
                title="Sair"
                className="p-1.5 rounded-md hover:bg-white/10 text-white/75 hover:text-white transition-colors"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          )}
        </nav>
      </div>
    </header>
  );
}

export function SecurityFooter() {
  return (
    <footer className="mt-auto border-t border-slate-200 bg-white">
      <div className="max-w-7xl mx-auto px-6 py-3 flex items-center justify-between text-xs text-slate-500">
        <span className="flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5 text-lagos-navy" />
          Ambiente seguro · Dados isolados por contexto (PostgreSQL RLS + S3)
        </span>
        <span>Lagos Data Intelligence / Estúdio de Vídeos</span>
      </div>
    </footer>
  );
}
