const path = require('path');

const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001';

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  async rewrites() {
    return [
      // Proxy API to same origin — eliminates CORS preflight (OPTIONS) for every request
      { source: '/api-backend/:path*', destination: `${apiUrl}/:path*` },
    ];
  },
  experimental: {
    serverComponentsExternalPackages: ['next-auth'],
  },
  // Force transpilation through Babel for problematic files (optional - try SWC first)
  transpilePackages: [],
  webpack: (config) => {
    // Resolve clsx and @xyflow/react so app finds them (monorepo / hoisted layout)
    const fs = require('fs');
    const rootNodeModules = path.resolve(__dirname, '../../node_modules');
    const webNodeModules = path.resolve(__dirname, 'node_modules');
    const cwdNodeModules = path.resolve(process.cwd(), 'node_modules');
    const clsxPaths = [
      path.join(rootNodeModules, 'clsx'),
      path.join(webNodeModules, 'clsx'),
      path.join(cwdNodeModules, 'clsx'),
    ];
    const clsxPath = clsxPaths.find((p) => fs.existsSync(p));
    if (clsxPath) {
      config.resolve.alias = { ...config.resolve.alias, clsx: path.resolve(clsxPath) };
    }
    const xyflowPath = [rootNodeModules, webNodeModules, cwdNodeModules]
      .map((base) => path.join(base, '@xyflow', 'react'))
      .find((p) => fs.existsSync(p));
    if (xyflowPath) {
      config.resolve.alias = { ...config.resolve.alias, '@xyflow/react': path.resolve(xyflowPath) };
    }
    config.resolve.modules = [
      path.resolve(rootNodeModules),
      path.resolve(webNodeModules),
      path.resolve(cwdNodeModules),
      'node_modules',
      ...(config.resolve.modules || []),
    ];
    // Ensure Next.js internal loaders (e.g. next-flight-client-entry-loader) resolve from root when using pnpm hoisting
    config.resolveLoader = config.resolveLoader || {};
    config.resolveLoader.modules = [
      webNodeModules,
      rootNodeModules,
      cwdNodeModules,
      'node_modules',
      ...(config.resolveLoader.modules || []),
    ];
    return config;
  },
};

module.exports = nextConfig;
