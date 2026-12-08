'use client'

import { LANGUAGE_NAMES, STYLE_LABELS, type JobDto } from '@loopsmith/shared'

import { formatDateTime } from '@/lib/format'
import { isFinished } from '@/lib/jobs'

import { AlertIcon, RefreshIcon, VideoFrameIcon } from './icons'
import { ProgressBar } from './progress-bar'
import { StatusBadge } from './status-badge'

interface JobListProps {
  jobs: readonly JobDto[]
  status: 'loading' | 'ready' | 'error'
  selectedId: string | undefined
  onSelect: (id: string) => void
  onRetry: () => void
}

export function JobList({ jobs, status, selectedId, onSelect, onRetry }: JobListProps) {
  return (
    <section
      aria-labelledby="recent-title"
      className="rounded-2xl border border-white/10 bg-zinc-900/70 p-5 shadow-xl shadow-black/20 sm:p-6"
    >
      <h2 id="recent-title" className="text-lg font-semibold tracking-tight">
        Recent videos
      </h2>

      {status === 'error' && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-rose-400/25 bg-rose-400/10 p-3.5 text-sm text-rose-200"
        >
          <p className="flex items-start gap-2">
            <AlertIcon className="mt-0.5 size-4 shrink-0" />
            Your videos could not be loaded. The server or its database may be unavailable right
            now.
          </p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 font-medium text-rose-50 transition-colors hover:bg-white/15"
          >
            <RefreshIcon className="size-4" />
            Try again
          </button>
        </div>
      )}

      {status === 'loading' && jobs.length === 0 && (
        <div role="status" className="mt-4 space-y-2">
          <span className="sr-only">Loading recent videos…</span>
          {[0, 1, 2].map((row) => (
            <div key={row} className="h-14 animate-pulse rounded-xl bg-white/5" />
          ))}
        </div>
      )}

      {status === 'ready' && jobs.length === 0 && (
        <div className="mt-4 flex flex-col items-center rounded-xl border border-dashed border-white/10 px-4 py-8 text-center">
          <VideoFrameIcon className="size-8 text-zinc-600" />
          <p className="mt-3 text-sm font-medium text-zinc-200">No videos yet</p>
          <p className="mt-1 text-sm text-zinc-400">Enter a topic to create your first one.</p>
        </div>
      )}

      {jobs.length > 0 && (
        <ul className="-mx-2 mt-3 space-y-1 px-1 py-1 lg:max-h-[28rem] lg:overflow-y-auto">
          {jobs.map((job) => (
            <li key={job.id}>
              <button
                type="button"
                onClick={() => onSelect(job.id)}
                aria-current={job.id === selectedId ? 'true' : undefined}
                className="flex w-full cursor-pointer flex-col gap-1 rounded-xl border border-transparent px-3 py-2.5 text-left transition-colors hover:bg-white/5 aria-[current=true]:border-violet-400/30 aria-[current=true]:bg-violet-400/10"
              >
                <span className="flex w-full items-center justify-between gap-3">
                  <span className="min-w-0 truncate text-sm font-medium text-zinc-100">
                    {job.topic}
                  </span>
                  <StatusBadge status={job.status} />
                </span>
                <span className="w-full truncate text-xs text-zinc-400">
                  {STYLE_LABELS[job.style]} · {LANGUAGE_NAMES[job.language]} ·{' '}
                  {formatDateTime(job.createdAt)}
                </span>
                {!isFinished(job) && (
                  <ProgressBar value={job.progress} className="mt-1.5 h-1 w-full" />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
