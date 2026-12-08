'use client'

import type { JobDto } from '@loopsmith/shared'
import { useEffect } from 'react'

import { ApiError, fetchJob, parseJobEvent } from '@/lib/api'
import { isFinished } from '@/lib/jobs'

const POLL_INTERVAL_MS = 2000

interface JobSubscriptionProps {
  jobId: string
  /** Must be stable (e.g. from `useCallback`); a new function restarts the subscription. */
  onJob: (job: JobDto) => void
}

/**
 * Keeps one unfinished job up to date. Renders nothing: it exists so that every job gets a
 * subscription with its own lifetime, which ends on unmount or when the job has finished.
 */
export function JobSubscription({ jobId, onJob }: JobSubscriptionProps) {
  useEffect(() => {
    const controller = new AbortController()
    const source = new EventSource(`/api/jobs/${jobId}/events`)
    let pollTimer: ReturnType<typeof setTimeout> | undefined

    const stop = () => {
      controller.abort()
      source.close()
      clearTimeout(pollTimer)
    }

    const receive = (job: JobDto) => {
      onJob(job)
      if (isFinished(job)) stop()
    }

    const poll = async () => {
      try {
        receive(await fetchJob(jobId, controller.signal))
      } catch (error) {
        // The job is gone, so there is nothing left to wait for. Anything else is temporary.
        if (error instanceof ApiError && error.status === 404) return
      }
      if (!controller.signal.aborted) pollTimer = setTimeout(poll, POLL_INTERVAL_MS)
    }

    source.addEventListener('job', (event) => {
      const job = parseJobEvent(event.data)
      if (job) receive(job)
    })
    // EventSource would keep reconnecting on its own, which never succeeds when the stream is
    // blocked (for example by a buffering proxy). Plain polling works everywhere.
    source.addEventListener('error', () => {
      source.close()
      void poll()
    })

    return stop
  }, [jobId, onJob])

  return null
}
