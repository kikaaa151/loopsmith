import type { Prisma, VideoJob } from '@loopsmith/db'
import { loadConfig } from '@loopsmith/shared/server'
import { UnrecoverableError } from 'bullmq'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { PipelineOptions, PipelineResult } from './pipeline'
import { createProcessor, type JobStore, type QueueJob } from './processor'
import { createProviders } from './providers'

const JOB_ID = 'job-1'
const config = loadConfig({})
const providers = createProviders(config)

const row: VideoJob = {
  id: JOB_ID,
  topic: 'Black holes',
  style: 'educational',
  language: 'en',
  status: 'queued',
  stage: 'queued',
  progress: 0,
  script: null,
  providers: null,
  videoPath: null,
  durationSec: null,
  error: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
}

const result: PipelineResult = {
  script: {
    title: 'Black holes',
    hook: 'Hook line.',
    points: ['Point one.', 'Point two.', 'Point three.'],
    cta: 'Call to action.',
    keywords: ['galaxy'],
  },
  videoPath: '/data/videos/job-1.mp4',
  durationSec: 12.5,
  providers: { llm: 'mock', tts: 'silent', images: 'gradient' },
}

function queueJob(attemptsMade = 0, attempts?: number): QueueJob {
  return { data: { jobId: JOB_ID }, attemptsMade, opts: { attempts } }
}

/** A store that records every update; `failWhen` makes matching updates fail. */
function fakeStore(
  found: VideoJob | null = row,
  failWhen: (data: Prisma.VideoJobUpdateInput) => boolean = () => false,
) {
  const updates: Prisma.VideoJobUpdateInput[] = []
  const jobs: JobStore = {
    findUnique: async () => found,
    async update({ data }) {
      if (failWhen(data)) throw new Error('database is down')
      updates.push(data)
    },
  }
  return { jobs, updates }
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('video job processor', () => {
  it('fails without retrying when the row is missing', async () => {
    const { jobs, updates } = fakeStore(null)
    const run = vi.fn()

    await expect(
      createProcessor({ config, providers, jobs, run })(queueJob(0, 3)),
    ).rejects.toBeInstanceOf(UnrecoverableError)
    expect(run).not.toHaveBeenCalled()
    expect(updates).toEqual([])
  })

  it('stores throttled progress and then the finished video', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { jobs, updates } = fakeStore()
    const signal = new AbortController().signal
    const run = vi.fn(async ({ onProgress }: PipelineOptions) => {
      onProgress('script', 5)
      onProgress('audio', 15)
      onProgress('audio', 40) // same stage within a second: skipped
      onProgress('render', 60)
      vi.advanceTimersByTime(1000)
      onProgress('render', 80)
      return result
    })

    await createProcessor({ config, providers, jobs, run })(queueJob(), 'token', signal)

    expect(run.mock.calls[0]?.[0]).toMatchObject({
      jobId: JOB_ID,
      input: { topic: 'Black holes', style: 'educational', language: 'en' },
      config,
      providers,
      signal,
    })
    expect(updates).toEqual([
      { status: 'processing', error: null },
      { stage: 'script', progress: 5 },
      { stage: 'audio', progress: 15 },
      { stage: 'render', progress: 60 },
      { stage: 'render', progress: 80 },
      {
        status: 'completed',
        stage: 'done',
        progress: 100,
        script: result.script,
        providers: result.providers,
        durationSec: 12.5,
        videoPath: 'videos/job-1.mp4',
      },
    ])
  })

  it.each([
    ['a job without retries', queueJob(0)],
    ['the last allowed attempt', queueJob(2, 3)],
  ])('marks the row failed with a short one-line message for %s', async (_case, job) => {
    const { jobs, updates } = fakeStore()
    const failure = new Error(`FFmpeg exited with code 1:\n${'Invalid data found.\n'.repeat(50)}`)
    const run = () => Promise.reject(failure)

    await expect(createProcessor({ config, providers, jobs, run })(job)).rejects.toBe(failure)

    const stored = updates.at(-1)
    expect(stored?.status).toBe('failed')
    expect(stored?.error).toMatch(/^FFmpeg exited with code 1: Invalid data found\. .*…$/)
    expect(stored?.error).toHaveLength(500)
  })

  it('keeps database error details out of the stored message', async () => {
    const { jobs, updates } = fakeStore()
    const failure = new Error('\nInvalid `prisma.videoJob.update()` invocation in\nC:\\app\\x.ts:1')
    failure.name = 'PrismaClientKnownRequestError'

    await expect(
      createProcessor({ config, providers, jobs, run: () => Promise.reject(failure) })(queueJob()),
    ).rejects.toBe(failure)

    expect(updates.at(-1)).toEqual({
      status: 'failed',
      error: 'The job could not be saved to the database',
    })
  })

  it('puts the row back to queued when BullMQ is going to retry', async () => {
    const { jobs, updates } = fakeStore()
    const failure = new Error('LLM request failed: HTTP 503')
    const run = async ({ onProgress }: PipelineOptions) => {
      onProgress('script', 5)
      throw failure
    }

    await expect(createProcessor({ config, providers, jobs, run })(queueJob(0, 3))).rejects.toBe(
      failure,
    )

    expect(updates).toEqual([
      { status: 'processing', error: null },
      { stage: 'script', progress: 5 },
      { status: 'queued', stage: 'queued', progress: 0 },
    ])
  })

  it('fails a row with invalid input for good', async () => {
    const { jobs, updates } = fakeStore({ ...row, language: 'xx' })
    const run = vi.fn()

    await expect(
      createProcessor({ config, providers, jobs, run })(queueJob(0, 3)),
    ).rejects.toBeInstanceOf(UnrecoverableError)
    expect(run).not.toHaveBeenCalled()
    expect(updates).toEqual([
      { status: 'failed', error: 'The job has an invalid topic, style or language' },
    ])
  })

  it('survives a lost progress update', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { jobs, updates } = fakeStore(row, (data) => data.stage === 'script')
    const run = async ({ onProgress }: PipelineOptions) => {
      onProgress('script', 5)
      return result
    }

    await createProcessor({ config, providers, jobs, run })(queueJob())

    expect(updates.at(-1)).toMatchObject({ status: 'completed', progress: 100 })
  })

  it('rethrows the pipeline error even when the failure cannot be stored', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { jobs } = fakeStore(row, (data) => data.status === 'failed')
    const failure = new Error('TTS is down')

    await expect(
      createProcessor({ config, providers, jobs, run: () => Promise.reject(failure) })(queueJob()),
    ).rejects.toBe(failure)
  })

  it('declares the three parameters BullMQ requires before it passes an abort signal', () => {
    expect(createProcessor({ config, providers, jobs: fakeStore().jobs })).toHaveLength(3)
  })
})
