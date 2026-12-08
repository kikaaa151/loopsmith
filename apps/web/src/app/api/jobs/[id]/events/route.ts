import type { JobDto } from '@loopsmith/shared'

import { isFinished } from '@/lib/jobs'
import { errorMessage, errorResponse, failureResponse } from '@/lib/server/http'
import { findJob } from '@/lib/server/jobs'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const POLL_INTERVAL_MS = 1000
const HEARTBEAT_INTERVAL_MS = 15_000

const STREAM_HEADERS = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  // `no-transform` also keeps the built-in gzip compression from buffering the events.
  'Cache-Control': 'no-cache, no-transform',
  'X-Accel-Buffering': 'no',
}

/**
 * Server-Sent Events for one job: its current state right away, then every change until it
 * is completed or failed.
 */
function jobEventStream(initial: JobDto, signal: AbortSignal): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  let pollTimer: ReturnType<typeof setTimeout> | undefined
  let heartbeatTimer: ReturnType<typeof setInterval> | undefined
  let open = true

  const release = () => {
    open = false
    clearTimeout(pollTimer)
    clearInterval(heartbeatTimer)
  }

  return new ReadableStream<Uint8Array>({
    start(controller) {
      const close = () => {
        if (!open) return
        release()
        controller.close()
      }
      const send = (chunk: string) => controller.enqueue(encoder.encode(chunk))

      let lastUpdatedAt: string | undefined
      const publish = (job: JobDto) => {
        if (job.updatedAt !== lastUpdatedAt) {
          lastUpdatedAt = job.updatedAt
          send(`event: job\ndata: ${JSON.stringify(job)}\n\n`)
        }
        if (isFinished(job)) close()
      }

      const poll = async () => {
        let job: JobDto | null = null
        try {
          job = await findJob(initial.id)
        } catch (error) {
          console.error(`[api] Event stream of job ${initial.id} lost:`, errorMessage(error))
        }
        if (!open) return
        // Without a readable job there is nothing left to report; the client falls back to polling.
        if (!job) return close()
        publish(job)
        if (open) pollTimer = setTimeout(poll, POLL_INTERVAL_MS)
      }

      // The client may already be gone by the time the first lookup has finished.
      if (signal.aborted) return close()
      signal.addEventListener('abort', close, { once: true })
      heartbeatTimer = setInterval(() => send(': heartbeat\n\n'), HEARTBEAT_INTERVAL_MS)
      publish(initial)
      if (open) pollTimer = setTimeout(poll, POLL_INTERVAL_MS)
    },
    cancel: release,
  })
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  let job: JobDto | null
  try {
    job = await findJob(id)
  } catch (error) {
    return failureResponse(error)
  }
  if (!job) return errorResponse(404, 'Job not found')

  // Next.js answers HEAD requests with this handler but never reads the body, so a stream
  // started for one would keep polling forever.
  const body = request.method === 'HEAD' ? null : jobEventStream(job, request.signal)
  return new Response(body, { headers: STREAM_HEADERS })
}
