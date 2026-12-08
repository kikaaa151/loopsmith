'use client'

import type { JobDto } from '@loopsmith/shared'
import { useCallback, useEffect, useReducer, useRef, useState, type ReactNode } from 'react'

import { fetchJobs } from '@/lib/api'
import { mergeJobs, pickLiveJobIds } from '@/lib/jobs'

import { CreateJobForm } from './create-job-form'
import { JobDetail } from './job-detail'
import { JobList } from './job-list'
import { JobSubscription } from './job-subscription'

interface State {
  jobs: JobDto[]
  listStatus: 'loading' | 'ready' | 'error'
}

type Action =
  | { type: 'list-requested' }
  | { type: 'list-loaded'; jobs: JobDto[] }
  | { type: 'list-failed' }
  | { type: 'job-received'; job: JobDto }

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'list-requested':
      return { ...state, listStatus: 'loading' }
    case 'list-loaded':
      return { jobs: mergeJobs(state.jobs, action.jobs), listStatus: 'ready' }
    case 'list-failed':
      return { ...state, listStatus: 'error' }
    case 'job-received':
      return { ...state, jobs: mergeJobs(state.jobs, [action.job]) }
  }
}

interface StudioProps {
  /** Rendered across the top on wide screens and below the form on narrow ones. */
  notice?: ReactNode
}

/** The interactive part of the page: the form, the selected job and the list of recent jobs. */
export function Studio({ notice }: StudioProps) {
  const [{ jobs, listStatus }, dispatch] = useReducer(reducer, { jobs: [], listStatus: 'loading' })
  const [selectedId, setSelectedId] = useState<string>()
  const detailPanel = useRef<HTMLDivElement>(null)

  const loadJobs = useCallback(async (signal?: AbortSignal) => {
    try {
      dispatch({ type: 'list-loaded', jobs: await fetchJobs(signal) })
    } catch {
      if (!signal?.aborted) dispatch({ type: 'list-failed' })
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void loadJobs(controller.signal)
    return () => controller.abort()
  }, [loadJobs])

  const handleJob = useCallback((job: JobDto) => dispatch({ type: 'job-received', job }), [])

  // Without an explicit choice the newest job is shown.
  const selectedJob = jobs.find((job) => job.id === selectedId) ?? jobs[0]

  const selectJob = (id: string) => {
    setSelectedId(id)
    // In the single-column layout the detail panel can be outside the viewport: below the
    // form after creating a job, above the list after picking one.
    const top = detailPanel.current?.getBoundingClientRect().top
    if (top !== undefined && (top < 0 || top > window.innerHeight * 0.6)) {
      detailPanel.current?.scrollIntoView()
    }
  }

  // Narrow screens show one column in the order form, notice, detail, list (set with `order`,
  // the left column wrapper dissolves there). Wide screens put form and list on the left.
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start xl:grid-cols-[24rem_minmax(0,1fr)]">
      {notice}
      <div className="contents lg:flex lg:flex-col lg:gap-6">
        <div className="order-1 lg:order-none">
          <CreateJobForm
            onCreated={(job) => {
              handleJob(job)
              selectJob(job.id)
            }}
          />
        </div>
        <div className="order-4 lg:order-none">
          <JobList
            jobs={jobs}
            status={listStatus}
            selectedId={selectedJob?.id}
            onSelect={selectJob}
            onRetry={() => {
              dispatch({ type: 'list-requested' })
              void loadJobs()
            }}
          />
        </div>
      </div>
      <div ref={detailPanel} className="order-3 scroll-mt-4 lg:order-none">
        <JobDetail job={selectedJob} loading={listStatus === 'loading'} />
      </div>
      {pickLiveJobIds(jobs, selectedJob?.id).map((id) => (
        <JobSubscription key={id} jobId={id} onJob={handleJob} />
      ))}
    </div>
  )
}
