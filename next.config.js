/** @type {import('next').NextConfig} */
// Server-side proxy target, evaluated at build time. In Coolify use the API's
// internal URL (for example http://cmp-api:4010) so the browser only talks to
// the frontend origin via /backend/*.
const apiTarget = (
  process.env.API_PROXY_TARGET ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:4010'
).replace(/\/+$/, '');

const nextConfig = {
  eslint: {
    ignoreDuringBuilds: true,
  },
  images: {
    unoptimized: true,
  },
  async rewrites() {
    return [
      {
        source: '/backend/:path*',
        destination: `${apiTarget}/:path*`,
      },
    ];
  },
};

module.exports = nextConfig;
