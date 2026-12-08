import { QUEUE_NAME } from '@loopsmith/shared'
import { loadConfig, type VideoJobPayload } from '@loopsmith/shared/server'
import { Queue } from 'bullmq'
import IORedis from 'ioredis'

import { errorMessage } from './http'

const JOB_NAME = 'render'

/** How long a request waits for Redis before the queue counts as unavailable. */
const QUEUE_TIMEOUT_MS = 5000

type RenderQueue = Queue<VideoJobPayload, unknown, typeof JOB_NAME>

// Cached on globalThis so Next.js hot reloads do not open a new Redis connection every time.
const globalForQueue = globalThis as typeof globalThis & { __loopsmithQueue?: RenderQueue }

function getQueue(): RenderQueue {
  if (!globalForQueue.__loopsmithQueue) {
    // The client is created here because BullMQ can only load ioredis by itself from its
    // CommonJS build, which is not guaranteed to be the one in use.
    const connection = new IORedis(loadConfig().redisUrl, {
      maxRetriesPerRequest: null,
      // Fail commands right away while Redis is down. A buffered command would run after the
      // reconnect and enqueue a job whose request has long been answered with an error.
      enableOfflineQueue: false,
    })
    const queue: RenderQueue = new Queue(QUEUE_NAME, { connection })
    // BullMQ forwards the connection errors here. Without a listener it prints each failed
    // reconnect with a full stack trace; with one an unreachable Redis is just a log line.
    queue.on('error', (error) => console.error('[queue] Redis error:', errorMessage(error)))
    // BullMQ remembers a failed start (e.g. an unsupported Redis version) forever, so that
    // instance is dropped and the next request connects from scratch.
    queue.waitUntilReady().catch(() => {
      if (globalForQueue.__loopsmithQueue === queue) globalForQueue.__loopsmithQueue = undefined
      queue.close().catch(() => undefined)
      connection.disconnect()
    })
    globalForQueue.__loopsmithQueue = queue
  }
  return globalForQueue.__loopsmithQueue
}

function withTimeout<T>(promise: Promise<T>, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${what} timed out after ${QUEUE_TIMEOUT_MS} ms`)),
      QUEUE_TIMEOUT_MS,
    )
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

/** Hands a job over to the worker. Rejects when Redis cannot take it within a few seconds. */
export async function enqueueRenderJob(jobId: string): Promise<void> {
  const queue = getQueue()
  // `add` waits for the first connection without any limit and would still enqueue the job
  // once Redis comes back, so it is only called when the connection is known to be up.
  await withTimeout(queue.waitUntilReady(), 'Connecting to Redis')
  await withTimeout(
    queue.add(
      JOB_NAME,
      { jobId },
      {
        jobId,
        attempts: 2,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: { count: 100 },
        removeOnFail: { count: 200 },
      },
    ),
    'Adding the job to the queue',
  )
}
