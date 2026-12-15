/** @type {import('next').NextConfig} */
const apiTarget = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3010').replace(/\/+$/, '');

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
