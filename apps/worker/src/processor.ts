import type { Prisma, VideoJob } from '@loopsmith/db'
import { createJobInputSchema, type JobStage } from '@loopsmith/shared'
import { videoRelativePath, type AppConfig, type VideoJobPayload } from '@loopsmith/shared/server'
import { UnrecoverableError, type Job } from 'bullmq'

import { errorMessage, log } from './logger'
import { runPipeline } from './pipeline'
import type { Providers } from './providers'

const PROGRESS_WRITE_INTERVAL_MS = 1000
const MAX_ERROR_LENGTH = 500

/** The part of `prisma.videoJob` the processor uses, small enough to fake in tests. */
export interface JobStore {
  findUnique(args: { where: { id: string } }): PromiseLike<VideoJob | null>
  update(args: { where: { id: string }; data: Prisma.VideoJobUpdateInput }): PromiseLike<unknown>
}

/** The part of a BullMQ job the processor reads. */
export type QueueJob = Pick<Job<VideoJobPayload>, 'data' | 'attemptsMade' | 'opts'>

export interface ProcessorOptions {
  config: AppConfig
  providers: Providers
  jobs: JobStore
  /** Replaceable so tests can run without providers and FFmpeg. */
  run?: typeof runPipeline
}

/** What the user sees for a failed job: one line, no stack trace, bounded length. */
function toUserMessage(reason: unknown): string {
  // Prisma messages quote source code and connection details; those belong in the log only.
  if (reason instanceof Error && reason.name.startsWith('PrismaClient')) {
    return 'The job could not be saved to the database'
  }
  const message = errorMessage(reason).replace(/\s+/g, ' ').trim() || 'Video generation failed'
  return message.length > MAX_ERROR_LENGTH ? `${message.slice(0, MAX_ERROR_LENGTH - 1)}…` : message
}

/** Same rule as BullMQ's own `Job.shouldRetryJob`, so the row only says `failed` for good. */
function isFinalAttempt(job: QueueJob, error: unknown): boolean {
  return error instanceof UnrecoverableError || job.attemptsMade + 1 >= (job.opts.attempts ?? 1)
}

/** Marks a job as failed for good; `reason` is an error or a ready-made message. */
export async function markJobFailed(jobs: JobStore, jobId: string, reason: unknown): Promise<void> {
  await jobs.update({
    where: { id: jobId },
    data: { status: 'failed', error: toUserMessage(reason) },
  })
}

/**
 * Persists progress at most about once per second (the renderer reports many times a second),
 * but never skips a stage change.
 */
function createProgressWriter(write: (stage: JobStage, progress: number) => PromiseLike<unknown>) {
  let lastStage: JobStage | undefined
  let lastWriteAt = 0
  let pending: Promise<unknown> = Promise.resolve()

  return {
    report(stage: JobStage, progress: number): void {
      const now = Date.now()
      if (stage === lastStage && now - lastWriteAt < PROGRESS_WRITE_INTERVAL_MS) return
      lastStage = stage
      lastWriteAt = now
      // Chained so the writes reach the database in order; a lost update must not fail the job.
      pending = pending
        .then(() => write(stage, progress))
        .catch((error: unknown) => log.warn(`Could not store progress: ${errorMessage(error)}`))
    },
    /** Resolves once every reported update has been written. */
    flush: (): Promise<unknown> => pending,
  }
}

/** Creates the BullMQ processor that turns one queued `VideoJob` row into a video. */
export function createProcessor(options: ProcessorOptions) {
  const { config, providers, jobs, run = runPipeline } = options

  // BullMQ only passes an AbortSignal to processors that declare all three parameters.
  return async function processVideoJob(
    job: QueueJob,
    _token?: string,
    signal?: AbortSignal,
  ): Promise<void> {
    const { jobId } = job.data
    const row = await jobs.findUnique({ where: { id: jobId } })
    if (!row) throw new UnrecoverableError(`Video job ${jobId} does not exist`)

    const update = (data: Prisma.VideoJobUpdateInput) => jobs.update({ where: { id: jobId }, data })
    const progress = createProgressWriter((stage, value) => update({ stage, progress: value }))
    try {
      const input = createJobInputSchema.safeParse(row)
      if (!input.success) {
        throw new UnrecoverableError('The job has an invalid topic, style or language')
      }
      await update({ status: 'processing', error: null })

      const result = await run({
        jobId,
        input: input.data,
        config,
        providers,
        onProgress: progress.report,
        signal,
      })

      // Progress writes still in flight must land before the final state, not after it.
      await progress.flush()
      await update({
        status: 'completed',
        stage: 'done',
        progress: 100,
        script: result.script,
        providers: result.providers,
        durationSec: result.durationSec,
        videoPath: videoRelativePath(jobId),
      })
    } catch (error) {
      await progress.flush()
      try {
        if (isFinalAttempt(job, error)) {
          await markJobFailed(jobs, jobId, error)
        } else {
          await update({ status: 'queued', stage: 'queued', progress: 0 })
        }
      } catch (updateError) {
        log.error(`Could not store the failure of job ${jobId}: ${errorMessage(updateError)}`)
      }
      throw error
    }
  }
}
