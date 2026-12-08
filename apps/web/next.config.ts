import path from 'node:path'

import type { NextConfig } from 'next'

const repoRoot = path.join(__dirname, '../..')

// Next.js only reads .env files from this directory, while local development keeps a single
// .env in the monorepo root. Variables that are already set are never overridden.
try {
  process.loadEnvFile(path.join(repoRoot, '.env'))
} catch {
  // No root .env (Docker, CI): configuration comes from real environment variables.
}

const nextConfig: NextConfig = {
  output: 'standalone',
  // Trace from the monorepo root so the standalone build also contains the workspace packages.
  outputFileTracingRoot: repoRoot,
  // Both workspace packages ship TypeScript source.
  transpilePackages: ['@loopsmith/shared', '@loopsmith/db'],
  // Loaded by Node.js at runtime instead of being bundled: a bundler picks BullMQ's ESM build,
  // which cannot load its ioredis peer dependency by itself.
  serverExternalPackages: ['bullmq', 'ioredis'],
}

export default nextConfig
