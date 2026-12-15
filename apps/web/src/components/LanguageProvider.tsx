'use client';
/**
 * Provedor global de internacionalização (PT-BR e EN) da interface Web.
 * Mantém a preferência de idioma persistida em localStorage e atualiza o atributo `lang` do HTML.
 */

import { createContext, useContext, useEffect, useState } from 'react';
import { UI_TEXT, type Language } from '@/lib/i18n';

interface LanguageContextValue {
  lang: Language;
  setLang: (lang: Language) => void;
  t: (typeof UI_TEXT)['pt'] | (typeof UI_TEXT)['en'];
}

const STORAGE_KEY = 'lagos-lang';

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'pt',
  setLang: () => {},
  t: UI_TEXT.pt,
});

/**
 * Envolve a árvore React disponibilizando o idioma atual, o alternador e o dicionário traduzido.
 */
export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Language>('pt');

  // Restaura o idioma salvo pelo usuário após a montagem no navegador
  useEffect(() => {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'pt') {
      setLangState(saved);
    }
  }, []);

  /** Atualiza o idioma ativo, persiste em localStorage e sincroniza `document.documentElement.lang`. */
  function setLang(next: Language) {
    setLangState(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, next);
    }
    if (typeof document !== 'undefined') {
      document.documentElement.lang = next === 'en' ? 'en-US' : 'pt-BR';
    }
  }

  return (
    <LanguageContext.Provider value={{ lang, setLang, t: UI_TEXT[lang] }}>
      {children}
    </LanguageContext.Provider>
  );
}

/**
 * Hook de acesso ao contexto de idioma (`lang`, `setLang` e `t`).
 */
export function useLanguage() {
  return useContext(LanguageContext);
}
