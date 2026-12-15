'use client';
/**
 * Página de autenticação do Estúdio Lagos.
 * Oferece login padrão por e-mail/senha, atalho em 1 clique e lista de contas da equipe.
 */

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Lock, LogIn, ShieldCheck } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { useLanguage } from '@/components/LanguageProvider';
import { formatRole } from '@/lib/i18n';

/** Contas pré-configuradas da equipe Lagos para acesso rápido no estúdio. */
const DEMO_ACCOUNTS = [
  {
    label: 'Wanessa · Análise de Dados',
    roleHint: 'Padrão na abertura · Acesso total aos 6 contextos',
    tag: 'ADMIN_LAGOS',
    email: 'wanessa@lagos.studio',
    highlight: true,
  },
  {
    label: 'Irma · Liderança',
    roleHint: 'Acesso total, cadastros, Drive e aprovações',
    tag: 'ADMIN_LAGOS',
    email: 'irma@lagos.studio',
    highlight: false,
  },
  {
    label: 'Bárbara · Liderança',
    roleHint: 'Acesso total, cadastros, Drive e aprovações',
    tag: 'ADMIN_LAGOS',
    email: 'barbara@lagos.studio',
    highlight: false,
  },
  {
    label: 'Larissa · Gestão de Projetos',
    roleHint: 'Acesso total, cadastros, Drive e aprovações',
    tag: 'ADMIN_LAGOS',
    email: 'larissa@lagos.studio',
    highlight: false,
  },
  {
    label: 'Ananda · Gestão de Projetos',
    roleHint: 'Acesso total, cadastros, Drive e aprovações',
    tag: 'ADMIN_LAGOS',
    email: 'ananda@lagos.studio',
    highlight: false,
  },
  {
    label: 'Ítalo · Gestão de Projetos',
    roleHint: 'Pasta única do Drive e acompanhamento de entregas',
    tag: 'GESTAO_PROJETOS',
    email: 'italo@lagos.studio',
    highlight: false,
  },
  {
    label: 'Ana · Ciência de Dados',
    roleHint: 'Dados, edição via prompt, render e entrega',
    tag: 'ANALISTA',
    email: 'ana@lagos.studio',
    highlight: false,
  },
  {
    label: 'Gustavo · Ciência de Dados',
    roleHint: 'Dados, edição via prompt, render e entrega',
    tag: 'ANALISTA',
    email: 'gustavo@lagos.studio',
    highlight: false,
  },
  {
    label: 'Daniel Crespo · Ciência de Dados',
    roleHint: 'Dados, edição via prompt, render e entrega',
    tag: 'ANALISTA',
    email: 'daniel.crespo@lagos.studio',
    highlight: false,
  },
  {
    label: 'Hellen · Análise de Dados',
    roleHint: 'Dados, edição via prompt, render e entrega',
    tag: 'ANALISTA',
    email: 'hellen@lagos.studio',
    highlight: false,
  },
  {
    label: 'Jéssica · Análise de Dados',
    roleHint: 'Dados, edição via prompt, render e entrega',
    tag: 'ANALISTA',
    email: 'jessica@lagos.studio',
    highlight: false,
  },
  {
    label: 'James · Análise de Dados',
    roleHint: 'Dados, edição via prompt, render e entrega',
    tag: 'ANALISTA',
    email: 'james@lagos.studio',
    highlight: false,
  },
  {
    label: 'Ellen Alfredo · Análise de Dados',
    roleHint: 'Dados, edição via prompt, render e entrega',
    tag: 'ANALISTA',
    email: 'ellen.alfredo@lagos.studio',
    highlight: false,
  },
];

/**
 * Tela de login com suporte à alternância de idioma PT/EN e feedback de erro.
 */
export default function LoginPage() {
  const router = useRouter();
  const { lang, setLang } = useLanguage();
  const [email, setEmail] = useState('wanessa@lagos.studio');
  const [password, setPassword] = useState('Senha@123');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Autentica a conta informada na API e redireciona para o painel inicial. */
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

  /** Handler de envio do formulário tradicional de login. */
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await loginWithAccount(email, password);
  }

  return (
    <div className="min-h-screen bg-lagos-surface dark:bg-[#090D16] flex flex-col">
      <header className="bg-gradient-to-r from-[#111B73] to-[#17258F] text-white px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="bg-white text-lagos-navy px-3 py-1 rounded-lg font-display font-extrabold text-lg tracking-wider flex items-center gap-1">
              <span>LAG</span>
              <span className="w-3.5 h-3.5 rounded-full border-[3px] border-lagos-cyan inline-block" />
              <span>S</span>
            </div>
            <div>
              <div className="text-sm font-semibold">
                {lang === 'en' ? 'Automated Video Studio' : 'Estúdio de Vídeos Automatizados'}
              </div>
              <div className="text-[10px] tracking-[0.14em] text-white/65">
                LAGOS DATA INTELLIGENCE
              </div>
            </div>
          </div>
          <div className="inline-flex items-center rounded-lg border border-white/20 bg-white/10 overflow-hidden text-xs font-semibold">
            <button
              type="button"
              onClick={() => setLang('pt')}
              className={`px-2.5 py-1 transition-colors ${lang === 'pt' ? 'bg-lagos-cyan text-[#111B73] font-bold' : 'text-white/80 hover:text-white'}`}
            >
              PT
            </button>
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-2.5 py-1 transition-colors ${lang === 'en' ? 'bg-lagos-cyan text-[#111B73] font-bold' : 'text-white/80 hover:text-white'}`}
            >
              EN
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-2xl bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#2D3748] shadow-sm p-8 space-y-6">
          <div>
            <h1 className="font-display text-2xl font-bold text-lagos-navy dark:text-[#F8FAFC]">
              {lang === 'en' ? 'Studio Sign In' : 'Acesso ao Estúdio'}
            </h1>
            <p className="text-sm text-slate-500 dark:text-[#94A3B8] mt-1">
              {lang === 'en'
                ? 'Sign in with your Lagos account or use quick access below.'
                : 'Entre com sua conta Lagos ou use o acesso rápido abaixo.'}
            </p>
          </div>

          {error && (
            <div className="bg-red-50 dark:bg-rose-950/50 border border-red-200 dark:border-rose-800 text-red-800 dark:text-rose-200 px-3.5 py-2.5 rounded-xl text-sm">
              {error}
            </div>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => void loginWithAccount('wanessa@lagos.studio')}
            className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            <ShieldCheck className="w-4 h-4" />
            {lang === 'en'
              ? `1-Click Sign In as Wanessa · Data Analysis (${formatRole('ADMIN_LAGOS', 'en')})`
              : `Entrar em 1 Clique como Wanessa · Análise de Dados (${formatRole('ADMIN_LAGOS', 'pt')})`}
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
              {busy ? (lang === 'en' ? 'Signing in...' : 'Autenticando...') : (lang === 'en' ? 'Sign In to Studio' : 'Entrar no Estúdio')}
            </button>
          </form>

          <div className="pt-4 border-t border-slate-100 dark:border-[#2D3748] space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-[#94A3B8]">
              {lang === 'en' ? 'Official Lagos Team · 13 Members (Password: Senha@123)' : 'Equipe Oficial Lagos · 13 Integrantes (Senha: Senha@123)'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  disabled={busy}
                  onClick={() => void loginWithAccount(acc.email)}
                  className={`text-left px-3 py-2.5 rounded-xl border transition-colors ${
                    acc.highlight
                      ? 'border-lagos-navy dark:border-[#0EA5E9] bg-indigo-50/70 dark:bg-[#1E293B] text-lagos-navy dark:text-[#F8FAFC] hover:bg-indigo-100 dark:hover:bg-[#1E293B]/80'
                      : 'border-slate-200 dark:border-[#2D3748] bg-slate-50 dark:bg-[#1E293B] hover:bg-indigo-50 dark:hover:bg-[#1E293B]/80 hover:border-indigo-200 text-slate-700 dark:text-[#CBD5E1]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold">{acc.label}</div>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                        acc.tag === 'ADMIN_LAGOS'
                          ? 'bg-lagos-navy text-white'
                          : acc.tag === 'GESTAO_PROJETOS'
                            ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-900 dark:text-sky-300'
                            : 'bg-slate-200 dark:bg-[#0F172A] text-slate-700 dark:text-[#CBD5E1]'
                      }`}
                    >
                      {formatRole(acc.tag, lang)}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-[#94A3B8] mt-0.5">{acc.roleHint}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="text-xs text-slate-400 dark:text-[#94A3B8] flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            {lang === 'en'
              ? 'Client data, files, and history are strictly isolated per client.'
              : 'Dados, arquivos e históricos isolados por cliente.'}
          </div>
        </div>
      </main>
    </div>
  );
}
