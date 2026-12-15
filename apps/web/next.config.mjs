/**
 * Configuração principal do Next.js para o frontend Web do Lagos Estúdio de Vídeos.
 * Transpila os pacotes internos do monorepo e configura o proxy local para a API.
 */
/** @type {import('next').NextConfig} */
const nextConfig = {
  // Garante a compilação dos pacotes compartilhados e do motor de vídeo pelo Next.js
  transpilePackages: ['@lagos/shared', '@lagos/video-engine'],
  async rewrites() {
    // Em ambiente Netlify, o roteamento da API é tratado pelas funções/redirecionamentos da plataforma
    if (process.env.NETLIFY === 'true') {
      return [];
    }
    // Resolve a URL base interna da API removendo barras finais redundantes
    const apiTarget = (
      process.env.API_INTERNAL_URL ||
      process.env.API_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      'http://127.0.0.1:4001'
    )
      .trim()
      .replace(/\/+$/, '');
    return [
      {
        source: '/api/:path*',
        destination: `${apiTarget}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
