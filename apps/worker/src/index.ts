import { getPrisma } from '@loopsmith/db'
import { QUEUE_NAME } from '@loopsmith/shared'
import {
  ensureStorageDirs,
  redisConnectionFromUrl,
  type VideoJobPayload,
} from '@loopsmith/shared/server'
import { Worker } from 'bullmq'

import { bootstrap } from './bootstrap'
import { errorMessage, log } from './logger'
import { createProcessor, markJobFailed } from './processor'

async function main(): Promise<void> {
  const { config, providers } = await bootstrap()

  await ensureStorageDirs(config.storageDir)

  const prisma = getPrisma()
  const jobs = prisma.videoJob
  const worker = new Worker<VideoJobPayload, void>(
    QUEUE_NAME,
    createProcessor({ config, providers, jobs }),
    {
      connection: redisConnectionFromUrl(config.redisUrl),
      concurrency: config.workerConcurrency,
    },
  )

  worker.on('ready', () => {
    log.info(`Waiting for jobs on "${QUEUE_NAME}" (concurrency ${config.workerConcurrency})`)
  })
  worker.on('active', (job) => {
    log.info(`Job ${job.data.jobId} started (attempt ${job.attemptsMade + 1})`)
  })
  worker.on('completed', (job) => {
    log.info(`Job ${job.data.jobId} completed`)
  })
  worker.on('failed', (job, error) => {
    if (!job) {
      log.error('A job failed:', error)
      return
    }
    const { jobId } = job.data
    log.error(
      `Job ${jobId} failed (attempt ${job.attemptsMade} of ${job.opts.attempts || 1}):`,
      error,
    )
    // A job whose worker died mid-way more than once is failed by BullMQ itself without
    // running the processor, so nothing else would ever take its row out of `processing`.
    if (job.deferredFailure) {
      const reason = 'The worker stopped unexpectedly while processing this job'
      markJobFailed(jobs, jobId, reason).catch((updateError: unknown) => {
        log.error(`Could not store the failure of job ${jobId}:`, updateError)
      })
    }
  })
  worker.on('stalled', (queueJobId) => {
    log.warn(`Queue job ${queueJobId} stalled and was put back in the queue`)
  })
  worker.on('error', (error) => {
    log.error(`Queue error: ${error.message}`)
  })

  let closing = false
  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    if (closing) return
    closing = true
    log.info(`${signal} received, finishing active jobs before exit`)
    await worker.close()
    await prisma.$disconnect()
    process.exit(0)
  }
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      shutdown(signal).catch((error: unknown) => {
        log.error('Shutdown failed:', error)
        process.exit(1)
      })
    })
  }
}

// Startup fails for configuration reasons, and their messages already say what to fix.
main().catch((error: unknown) => {
  log.error(`Worker could not start: ${errorMessage(error)}`)
  process.exit(1)
})
