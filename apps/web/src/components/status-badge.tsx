import type { JobStatus } from '@loopsmith/shared'

const STATUS_LABELS: Record<JobStatus, string> = {
  queued: 'Queued',
  processing: 'Processing',
  completed: 'Completed',
  failed: 'Failed',
}

const STATUS_STYLES: Record<JobStatus, string> = {
  queued: 'bg-zinc-400/10 text-zinc-300 ring-zinc-400/25',
  processing: 'bg-violet-400/10 text-violet-200 ring-violet-400/30',
  completed: 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/30',
  failed: 'bg-rose-400/10 text-rose-300 ring-rose-400/30',
}

export function StatusBadge({ status }: { status: JobStatus }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_STYLES[status]}`}
    >
      <span
        aria-hidden="true"
        className={`size-1.5 rounded-full bg-current ${status === 'processing' ? 'animate-pulse motion-reduce:animate-none' : ''}`}
      />
      {STATUS_LABELS[status]}
    </span>
  )
}
