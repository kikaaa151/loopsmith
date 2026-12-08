import type { JobDto } from '@loopsmith/shared'

/** Browsers allow about six HTTP/1.1 connections per origin; keep some free for other requests. */
const MAX_LIVE_JOBS = 4

export function isFinished(job: Pick<JobDto, 'status'>): boolean {
  return job.status === 'completed' || job.status === 'failed'
}

/**
 * Merges job snapshots into a list ordered newest first. A list response and a live update
 * can arrive in any order, so for each job the snapshot with the latest `updatedAt` wins.
 */
export function mergeJobs(current: readonly JobDto[], incoming: readonly JobDto[]): JobDto[] {
  const byId = new Map(current.map((job) => [job.id, job]))
  for (const job of incoming) {
    const known = byId.get(job.id)
    if (!known || known.updatedAt <= job.updatedAt) byId.set(job.id, job)
  }
  return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

/**
 * Picks the unfinished jobs that get a live connection: the selected one first, then the
 * oldest, because the queue works through jobs in the order they were created.
 */
export function pickLiveJobIds(jobs: readonly JobDto[], selectedId: string | undefined): string[] {
  return jobs
    .filter((job) => !isFinished(job))
    .sort(
      (a, b) =>
        Number(b.id === selectedId) - Number(a.id === selectedId) ||
        a.createdAt.localeCompare(b.createdAt),
    )
    .slice(0, MAX_LIVE_JOBS)
    .map((job) => job.id)
}
