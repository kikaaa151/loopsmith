import path from 'node:path'

import { defineConfig } from 'prisma/config'

// Prisma 7 no longer reads .env files by itself. Prisma commands run with this package as the
// working directory, so pick up the monorepo root .env when it exists (local development).
try {
  process.loadEnvFile(path.resolve(process.cwd(), '../../.env'))
} catch {
  // No .env file: rely on real environment variables (Docker, CI).
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // `prisma generate` does not need a database, so a missing URL must not fail the install.
  datasource: { url: process.env.DATABASE_URL ?? '' },
})
