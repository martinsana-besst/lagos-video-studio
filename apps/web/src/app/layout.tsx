import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Lagos · Estúdio de Vídeos Automatizados',
  description: 'Plataforma central de geração de vídeos institucionais de relatórios - Lagos Data Intelligence',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className="font-sans antialiased min-h-screen flex flex-col">{children}</body>
    </html>
  );
}
