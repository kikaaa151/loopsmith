import { getPrisma, toJobDto, type PrismaClient } from '@loopsmith/db'
import type { CreateJobInput, JobDto } from '@loopsmith/shared'
import { assertSafeJobId } from '@loopsmith/shared/server'

const RECENT_JOBS_LIMIT = 20

/** The database is not configured, cannot be reached or rejected the query. */
export class DatabaseUnavailableError extends Error {
  constructor(cause: unknown) {
    super('Database unavailable', { cause })
    this.name = 'DatabaseUnavailableError'
  }
}

async function withDatabase<T>(run: (prisma: PrismaClient) => Promise<T>): Promise<T> {
  try {
    return await run(getPrisma())
  } catch (cause) {
    throw new DatabaseUnavailableError(cause)
  }
}

function isJobId(id: string): boolean {
  try {
    assertSafeJobId(id)
    return true
  } catch {
    return false
  }
}

export function createJob(input: CreateJobInput): Promise<JobDto> {
  return withDatabase(async (prisma) => {
    const job = await prisma.videoJob.create({
      data: { topic: input.topic, style: input.style, language: input.language },
    })
    return toJobDto(job)
  })
}

export function listRecentJobs(): Promise<JobDto[]> {
  return withDatabase(async (prisma) => {
    const jobs = await prisma.videoJob.findMany({
      orderBy: { createdAt: 'desc' },
      take: RECENT_JOBS_LIMIT,
    })
    return jobs.map(toJobDto)
  })
}

export async function findJob(id: string): Promise<JobDto | null> {
  // The id comes straight from the URL. A malformed one cannot belong to a job, and asking
  // the database anyway could fail in ways that look like an outage.
  if (!isJobId(id)) return null
  return withDatabase(async (prisma) => {
    const job = await prisma.videoJob.findUnique({ where: { id } })
    return job ? toJobDto(job) : null
  })
}

export function markJobFailed(id: string, error: string): Promise<JobDto> {
  return withDatabase(async (prisma) => {
    const job = await prisma.videoJob.update({ where: { id }, data: { status: 'failed', error } })
    return toJobDto(job)
  })
}

export function pingDatabase(): Promise<void> {
  return withDatabase(async (prisma) => {
    await prisma.$queryRaw`SELECT 1`
  })
}
