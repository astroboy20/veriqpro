/** @type {import('next').NextConfig} */
const nextConfig = {
  eslint: {
    // ESLint is run as a separate CI step; skip it during `next build`
    // so the build is not blocked by a missing eslint devDependency on
    // the Vercel build worker.
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
