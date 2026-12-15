/**
 * Configuração de tema e tokens visuais do Tailwind CSS para a identidade Lagos.
 * Habilita alternância de tema claro/escuro via classe CSS e define paleta e tipografia.
 */
/** @type {import('tailwindcss').Config} */
export default {
  // Alternância de tema escuro controlada pela classe `.dark` no elemento raiz
  darkMode: 'class',
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        lagos: {
          navy: '#111B73',
          deep: '#17258F',
          cyan: '#0EA5E9',
          magenta: '#FF005A',
          green: '#00F39A',
          rose: '#FF005A',
          surface: '#F6F7FB',
        },
      },
      fontFamily: {
        sans: ['var(--font-inter)', 'Inter', 'system-ui', 'sans-serif'],
        display: ['var(--font-space-grotesk)', 'Space Grotesk', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
