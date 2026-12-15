/**
 * Layout raiz da aplicação Next.js (App Router).
 * Injeta o script síncrono de inicialização do tema claro/escuro antes da hidratação
 * e envolve as páginas com os provedores globais de tema e idioma.
 */
import type { Metadata } from 'next';
import { LanguageProvider } from '@/components/LanguageProvider';
import { ThemeProvider } from '@/components/ThemeProvider';
import './globals.css';

export const metadata: Metadata = {
  title: 'Lagos · Estúdio de Vídeos Automatizados',
  description: 'Plataforma central de geração de vídeos institucionais de relatórios - Lagos Data Intelligence',
};

// Script inline executado antes da renderização para evitar flash visual ao restaurar o modo escuro
const themeInitScript = `
(function() {
  try {
    var t = localStorage.getItem('lagos-theme');
    if (t === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  } catch (e) {}
})();
`;

/**
 * Componente raiz que estrutura o documento HTML e fornece contexto de tema e idioma.
 */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="font-sans antialiased min-h-screen flex flex-col">
        <ThemeProvider>
          <LanguageProvider>{children}</LanguageProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
