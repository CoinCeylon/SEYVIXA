import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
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
