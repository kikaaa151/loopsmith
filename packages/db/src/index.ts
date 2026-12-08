import type { JobDto, Language, ProviderNames, Script, VideoStyle } from '@loopsmith/shared'
import { PrismaPg } from '@prisma/adapter-pg'

import { PrismaClient, type VideoJob } from './generated/prisma/client'

export { Prisma, PrismaClient } from './generated/prisma/client'
export type { VideoJob } from './generated/prisma/client'

// Cache the client on globalThis so Next.js hot reloads do not open a new pool every time.
const globalForPrisma = globalThis as typeof globalThis & { __loopsmithPrisma?: PrismaClient }

/**
 * Lazily creates the Prisma client. Nothing connects at import time, which keeps
 * `next build` and unit tests working without a database.
 */
export function getPrisma(): PrismaClient {
  if (!globalForPrisma.__loopsmithPrisma) {
    const connectionString = process.env.DATABASE_URL
    if (!connectionString) {
      throw new Error('DATABASE_URL is not set. Copy .env.example to .env or export the variable.')
    }
    globalForPrisma.__loopsmithPrisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString }),
    })
  }
  return globalForPrisma.__loopsmithPrisma
}

/** Maps a database row to the shape returned by the HTTP API. */
export function toJobDto(job: VideoJob): JobDto {
  return {
    id: job.id,
    topic: job.topic,
    // Validated by `createJobInputSchema` before the row was written.
    style: job.style as VideoStyle,
    language: job.language as Language,
    status: job.status,
    stage: job.stage,
    progress: job.progress,
    script: job.script as Script | null,
    providers: job.providers as ProviderNames | null,
    durationSec: job.durationSec,
    videoUrl: job.status === 'completed' && job.videoPath ? `/api/jobs/${job.id}/video` : null,
    error: job.error,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  }
}
