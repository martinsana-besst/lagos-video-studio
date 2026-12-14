'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Lock, LogIn, ShieldCheck } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';

const DEMO_ACCOUNTS = [
  {
    label: 'Ana · Admin Lagos',
    roleHint: 'Visão total dos 6 contextos e gestão global',
    email: 'admin@lagos.studio',
    highlight: true,
  },
  {
    label: 'Wanessa · Gestão de Projetos',
    roleHint: 'Pasta Drive + FEBRABAN & Sergipe',
    email: 'gestao@lagos.studio',
    highlight: false,
  },
  {
    label: 'Mariana · Analista FEBRABAN',
    roleHint: 'Isolada em FEBRABAN',
    email: 'mariana.analista@lagos.studio',
    highlight: false,
  },
  {
    label: 'Roberto · Aprovador FEBRABAN',
    roleHint: 'Aprovação FEBRABAN',
    email: 'roberto.aprovador@lagos.studio',
    highlight: false,
  },
  {
    label: 'Cliente FEBRABAN · Visualização',
    roleHint: 'Somente vídeos aprovados (CLIENTE_VIEW)',
    email: 'cliente.febraban@lagos.studio',
    highlight: false,
  },
  {
    label: 'Carla · Analista Sergipe',
    roleHint: 'Isolada em Governo de Sergipe',
    email: 'sergipe.analista@lagos.studio',
    highlight: false,
  },
  {
    label: 'João · Aprovador Sergipe',
    roleHint: 'Aprovação Governo de Sergipe',
    email: 'sergipe.aprovador@lagos.studio',
    highlight: false,
  },
  {
    label: 'Lucas · Analista Lagos Interno',
    roleHint: 'Uso interno + Avatar cartoon',
    email: 'lucas.interno@lagos.studio',
    highlight: false,
  },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('admin@lagos.studio');
  const [password, setPassword] = useState('Senha@123');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loginWithAccount(targetEmail: string, targetPassword = 'Senha@123') {
    setBusy(true);
    setError(null);
    setEmail(targetEmail);
    setPassword(targetPassword);
    try {
      await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: targetEmail, password: targetPassword }),
      });
      router.push('/');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao autenticar');
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await loginWithAccount(email, password);
  }

  return (
    <div className="min-h-screen bg-lagos-surface flex flex-col">
      <header className="bg-gradient-to-r from-[#111B73] to-[#17258F] text-white px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center gap-3">
          <div className="bg-white text-lagos-navy px-3 py-1 rounded-lg font-display font-extrabold text-lg tracking-wider flex items-center gap-1">
            <span>LAG</span>
            <span className="w-3.5 h-3.5 rounded-full border-[3px] border-lagos-cyan inline-block" />
            <span>S</span>
          </div>
          <div>
            <div className="text-sm font-semibold">Estúdio de Vídeos Automatizados</div>
            <div className="text-[10px] tracking-[0.14em] text-white/65">
              LAGOS DATA INTELLIGENCE
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-sm p-8 space-y-6">
          <div>
            <h1 className="font-display text-2xl font-bold text-lagos-navy">
              Acesso ao Estúdio
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Entre com sua conta Lagos ou use o acesso rápido abaixo para testar os contextos.
            </p>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-800 px-3.5 py-2.5 rounded-xl text-sm">
              {error}
            </div>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => void loginWithAccount('admin@lagos.studio')}
            className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            <ShieldCheck className="w-4 h-4" />
            Entrar em 1 Clique como Admin Lagos (6 Contextos)
          </button>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">E-mail</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-lagos-navy/30"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Senha</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-lagos-navy/30"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 px-4 rounded-xl bg-lagos-navy hover:bg-lagos-deep text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              <LogIn className="w-4 h-4" />
              {busy ? 'Autenticando...' : 'Entrar no Estúdio'}
            </button>
          </form>

          <div className="pt-4 border-t border-slate-100 space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Entrar direto com perfil do Seed (Senha: Senha@123)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  disabled={busy}
                  onClick={() => void loginWithAccount(acc.email)}
                  className={`text-left px-3 py-2 rounded-xl border transition-colors ${
                    acc.highlight
                      ? 'border-lagos-navy bg-indigo-50/70 text-lagos-navy hover:bg-indigo-100'
                      : 'border-slate-200 bg-slate-50 hover:bg-indigo-50 hover:border-indigo-200 text-slate-700'
                  }`}
                >
                  <div className="text-xs font-bold">{acc.label}</div>
                  <div className="text-[11px] text-slate-500">{acc.roleHint}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="text-xs text-slate-400 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            Dados, arquivos e históricos isolados por projeto (RNF-01).
          </div>
        </div>
      </main>
    </div>
  );
}
