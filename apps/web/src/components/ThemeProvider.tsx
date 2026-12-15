'use client';
/**
 * Provedor global de tema claro/escuro do estúdio.
 * Persiste a preferência no navegador e aplica a classe `.dark` no elemento `<html>`.
 */

import { createContext, useContext, useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark';

interface ThemeContextValue {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  setTheme: () => {},
  toggleTheme: () => {},
});

const STORAGE_KEY = 'lagos-theme';

/**
 * Provedor React que gerencia o estado do tema visual e o sincroniza com o DOM.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>('light');

  // Sincroniza o estado inicial com o valor salvo no localStorage ao hidratar no cliente
  useEffect(() => {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    const initial: ThemeMode = saved === 'dark' ? 'dark' : 'light';
    setThemeState(initial);
    document.documentElement.classList.toggle('dark', initial === 'dark');
  }, []);

  /** Define explicitamente o modo de tema e atualiza a classe CSS raiz. */
  function setTheme(next: ThemeMode) {
    setThemeState(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, next);
    }
    document.documentElement.classList.toggle('dark', next === 'dark');
  }

  /** Alterna entre tema claro e escuro. */
  function toggleTheme() {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

/**
 * Hook para leitura e alternância do tema claro/escuro em componentes clientes.
 */
export function useTheme() {
  return useContext(ThemeContext);
}
