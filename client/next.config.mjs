/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.NODE_ENV === 'development' ? '.next-dev' : '.next',
  reactStrictMode: true,
  // Dev only: by default compiled pages are thrown away after a short idle time and
  // rebuilt on the next visit, which made Landing -> Dashboard stall.
  onDemandEntries: {
    maxInactiveAge: 60 * 60 * 1000,
    pagesBufferLength: 10,
  },
  experimental: {
    // Rewrite barrel imports (`import { X } from 'lucide-react'`) to per-icon
    // modules so dev compiles a handful of icons, not all ~4,300 of them.
    // Note: listing these under `transpilePackages` defeats this optimisation.
    optimizePackageImports: ['lucide-react', 'framer-motion'],
  },
};

export default nextConfig;
