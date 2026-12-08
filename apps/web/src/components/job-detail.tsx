import {
  LANGUAGE_NAMES,
  STAGE_LABELS,
  STYLE_LABELS,
  type JobDto,
  type ProviderNames,
  type Script,
} from '@loopsmith/shared'
import type { ReactNode } from 'react'

import { formatDateTime, formatDuration } from '@/lib/format'
import { isFinished } from '@/lib/jobs'
import { PROVIDER_PARTS } from '@/lib/providers'

import { AlertIcon, ClockIcon, DownloadIcon, SpinnerIcon, VideoFrameIcon } from './icons'
import { ProgressBar } from './progress-bar'
import { StatusBadge } from './status-badge'

const panelClass =
  'rounded-2xl border border-white/10 bg-zinc-900/70 p-5 shadow-xl shadow-black/20 sm:p-6'
const sectionTitleClass = 'text-xs font-semibold tracking-wider text-zinc-400 uppercase'

function PreviewPlaceholder({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex size-full flex-col items-center justify-center gap-3 bg-linear-to-b from-zinc-800/60 to-zinc-950 p-6 text-center text-sm text-zinc-400">
      {icon}
      {children}
    </div>
  )
}

function previewContent(job: JobDto): ReactNode {
  if (job.videoUrl) {
    return (
      <video
        key={job.id}
        src={job.videoUrl}
        controls
        playsInline
        preload="metadata"
        aria-label={`Video: ${job.topic}`}
        className="size-full object-contain"
      />
    )
  }
  if (job.status === 'processing') {
    return (
      <PreviewPlaceholder
        icon={
          <SpinnerIcon className="size-8 animate-spin text-violet-300 motion-reduce:animate-none" />
        }
      >
        <p className="text-3xl font-semibold text-zinc-100 tabular-nums">{job.progress}%</p>
        <p>{STAGE_LABELS[job.stage]}</p>
      </PreviewPlaceholder>
    )
  }
  if (job.status === 'queued') {
    return (
      <PreviewPlaceholder icon={<ClockIcon className="size-8 text-zinc-500" />}>
        <p>{STAGE_LABELS[job.stage]}</p>
      </PreviewPlaceholder>
    )
  }
  return (
    <PreviewPlaceholder icon={<AlertIcon className="size-8 text-zinc-500" />}>
      <p>{job.status === 'failed' ? 'No video was rendered' : 'The video file is missing'}</p>
    </PreviewPlaceholder>
  )
}

function Preview({ job }: { job: JobDto }) {
  return (
    <div className="mx-auto aspect-9/16 w-full max-w-60 overflow-hidden rounded-2xl border border-white/10 bg-black shadow-2xl shadow-black/50 md:max-w-none">
      {previewContent(job)}
    </div>
  )
}

function ScriptView({ script, language }: { script: Script; language: string }) {
  return (
    <section aria-labelledby="script-title">
      <h3 id="script-title" className={sectionTitleClass}>
        Script
      </h3>
      <div lang={language} className="mt-3 space-y-4 text-sm leading-relaxed text-zinc-300">
        <p className="text-base font-semibold text-zinc-100">{script.title}</p>
        <p className="border-l-2 border-violet-400/60 pl-3 text-zinc-100">{script.hook}</p>
        <ol className="list-decimal space-y-2 pl-5 marker:text-zinc-500">
          {script.points.map((point, index) => (
            <li key={index} className="pl-1">
              {point}
            </li>
          ))}
        </ol>
        <p className="font-medium text-zinc-100">{script.cta}</p>
      </div>
    </section>
  )
}

function ProvidersView({ providers }: { providers: ProviderNames }) {
  return (
    <section aria-labelledby="providers-title">
      <h3 id="providers-title" className={sectionTitleClass}>
        Made with
      </h3>
      <dl className="mt-3 flex flex-wrap gap-2 text-xs">
        {PROVIDER_PARTS.map((part) => (
          <div
            key={part.key}
            className="flex items-center gap-2 rounded-lg bg-white/5 px-2.5 py-1.5 ring-1 ring-white/10 ring-inset"
          >
            <dt className="text-zinc-400">{part.label}</dt>
            <dd className="font-medium text-zinc-100">
              {providers[part.key]}
              {providers[part.key] === part.placeholder && (
                <span className="font-normal text-amber-200/80"> (placeholder)</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

interface JobDetailProps {
  job: JobDto | undefined
  /** True while the job list is still being fetched, i.e. a job may yet show up. */
  loading: boolean
}

export function JobDetail({ job, loading }: JobDetailProps) {
  if (!job) {
    return loading ? (
      <div aria-hidden="true" className={`${panelClass} animate-pulse`}>
        <div className="h-6 w-2/3 rounded-lg bg-white/10" />
        <div className="mt-3 h-4 w-1/2 rounded-lg bg-white/5" />
        <div className="mt-6 h-64 rounded-xl bg-white/5" />
      </div>
    ) : (
      <section
        aria-labelledby="detail-title"
        className={`${panelClass} flex min-h-80 flex-col items-center justify-center text-center`}
      >
        <VideoFrameIcon className="size-10 text-zinc-600" />
        <h2 id="detail-title" className="mt-4 font-semibold">
          Nothing to preview yet
        </h2>
        <p className="mt-1 max-w-xs text-sm text-zinc-400">
          Create a video and its progress, script and download link will show up here.
        </p>
      </section>
    )
  }

  return (
    <section
      aria-labelledby="detail-title"
      className={`${panelClass} grid grid-cols-1 gap-6 md:grid-cols-[14rem_minmax(0,1fr)] md:grid-rows-[auto_1fr] xl:grid-cols-[16rem_minmax(0,1fr)]`}
    >
      <header className="space-y-4 md:col-start-2">
        <div>
          <h2 id="detail-title" className="text-xl font-semibold tracking-tight break-words">
            {job.topic}
          </h2>
          <p className="mt-1 text-sm text-zinc-400">
            {STYLE_LABELS[job.style]} · {LANGUAGE_NAMES[job.language]} ·{' '}
            {formatDateTime(job.createdAt)}
          </p>
        </div>

        <div className="space-y-2.5">
          {/* A live region: screen readers announce every change of status or stage. */}
          <p role="status" className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-sm">
            <StatusBadge status={job.status} />
            <span className="text-zinc-300">
              {job.status === 'failed' && 'Stopped at: '}
              {STAGE_LABELS[job.stage]}
              {job.durationSec !== null && ` · ${formatDuration(job.durationSec)}`}
            </span>
          </p>
          {!isFinished(job) && (
            <div className="flex items-center gap-3">
              <ProgressBar value={job.progress} label="Video progress" className="h-2 grow" />
              <span className="w-10 text-right text-sm text-zinc-400 tabular-nums">
                {job.progress}%
              </span>
            </div>
          )}
        </div>
      </header>

      <div className="md:col-start-1 md:row-span-2 md:row-start-1">
        <Preview job={job} />
      </div>

      <div className="space-y-6 md:col-start-2">
        {job.status === 'failed' && (
          <p className="flex items-start gap-2 rounded-xl border border-rose-400/25 bg-rose-400/10 px-3 py-2.5 text-sm text-rose-200">
            <AlertIcon className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 break-words">
              {job.error ?? 'The video could not be created.'}
            </span>
          </p>
        )}
        {job.videoUrl && (
          <a
            href={`${job.videoUrl}?download=1`}
            download
            className="inline-flex items-center gap-2 rounded-xl bg-zinc-100 px-4 py-2.5 text-sm font-semibold text-zinc-900 transition-colors hover:bg-white"
          >
            <DownloadIcon className="size-4" />
            Download MP4
          </a>
        )}
        {job.script && <ScriptView script={job.script} language={job.language} />}
        {job.providers && <ProvidersView providers={job.providers} />}
      </div>
    </section>
  )
}
