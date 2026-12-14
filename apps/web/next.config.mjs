/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@lagos/shared', '@lagos/video-engine'],
  async rewrites() {
    if (process.env.NETLIFY === 'true') {
      return [];
    }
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
