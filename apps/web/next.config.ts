import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  experimental: {
    // Allow long-running live Serper + multi-page SourceX discovery calls (35–60s) through the API rewrite proxy.
    proxyTimeout: 120_000,
  },
  // DV5, Blueprint 7: keep owner-session cookies on the web origin; gateway remains the only API.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${process.env.GATEWAY_URL || 'http://127.0.0.1:4000'}/api/:path*` }];
  },
  webpack: (config, { isServer, webpack }) => {
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        crypto: false,
        util: false,
        fs: false,
        path: false,
        stream: false,
        buffer: false,
      };
      config.resolve.alias = {
        ...config.resolve.alias,
        'node:crypto': false,
        'node:util': false,
        'node:fs': false,
        'node:path': false,
        'node:stream': false,
        'node:buffer': false,
      };
      config.plugins.push(
        new webpack.NormalModuleReplacementPlugin(/^node:/, (resource: { request: string }) => {
          resource.request = resource.request.replace(/^node:/, '');
        })
      );
    }
    return config;
  },
};

export default nextConfig;
