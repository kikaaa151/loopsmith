#!/usr/bin/env node
// End-to-end smoke test against a running LoopSmith stack (for example `docker compose up`).
// It creates a job through the public API, waits for the worker to render it, downloads the
// MP4 and checks the live-update and range-request endpoints on the way.
//
// Usage: node scripts/e2e-demo.mjs
//   LOOPSMITH_URL   base URL of the web app (default http://localhost:3000)
//   E2E_OUTPUT_DIR  where the video and job JSON are written (default ./e2e-output)

import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const baseUrl = (process.env.LOOPSMITH_URL ?? 'http://localhost:3000').replace(/\/+$/, '')
const outputDir = path.resolve(process.env.E2E_OUTPUT_DIR ?? 'e2e-output')
const STARTUP_TIMEOUT_MS = 5 * 60_000
const JOB_TIMEOUT_MS = 15 * 60_000

async function waitForHealth() {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS
  let lastError = 'no response yet'
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(5000) })
      if (response.ok) return
      lastError = `HTTP ${response.status}`
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    }
    await sleep(3000)
  }
  throw new Error(`LoopSmith did not become healthy at ${baseUrl} (${lastError})`)
}

async function createJob() {
  const response = await fetch(`${baseUrl}/api/jobs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ topic: 'Why the sky is blue', style: 'educational', language: 'en' }),
  })
  const body = await response.json()
  if (response.status !== 201) {
    throw new Error(`Creating the job failed: HTTP ${response.status} ${JSON.stringify(body)}`)
  }
  return body
}

async function waitForJob(id) {
  const deadline = Date.now() + JOB_TIMEOUT_MS
  let lastLine = ''
  while (Date.now() < deadline) {
    const response = await fetch(`${baseUrl}/api/jobs/${id}`)
    if (!response.ok) throw new Error(`Reading the job failed: HTTP ${response.status}`)
    const job = await response.json()
    const line = `${job.status} / ${job.stage} / ${job.progress}%`
    if (line !== lastLine) {
      console.log(`  ${line}`)
      lastLine = line
    }
    if (job.status === 'completed') return job
    if (job.status === 'failed') throw new Error(`The job failed: ${job.error}`)
    await sleep(2000)
  }
  throw new Error('Timed out waiting for the job to finish')
}

/** The SSE endpoint must deliver the finished job as its first event. */
async function checkEvents(id) {
  const response = await fetch(`${baseUrl}/api/jobs/${id}/events`, {
    signal: AbortSignal.timeout(15_000),
  })
  const contentType = response.headers.get('content-type') ?? ''
  if (!response.ok || !contentType.includes('text/event-stream')) {
    throw new Error(`Unexpected SSE response: HTTP ${response.status} (${contentType})`)
  }
  const text = await response.text()
  const data = /^data: (.+)$/m.exec(text)?.[1]
  if (!data || JSON.parse(data).status !== 'completed') {
    throw new Error('The SSE stream did not deliver the completed job')
  }
}

async function downloadVideo(job) {
  const url = new URL(job.videoUrl, baseUrl)

  const partial = await fetch(url, { headers: { range: 'bytes=0-99' } })
  const chunk = Buffer.from(await partial.arrayBuffer())
  if (partial.status !== 206 || chunk.length !== 100) {
    throw new Error(`Range request failed: HTTP ${partial.status}, ${chunk.length} bytes`)
  }

  const response = await fetch(url)
  if (!response.ok) throw new Error(`Downloading the video failed: HTTP ${response.status}`)
  const video = Buffer.from(await response.arrayBuffer())
  // Every MP4 starts with a box whose type is "ftyp".
  if (video.length < 50_000 || video.subarray(4, 8).toString('latin1') !== 'ftyp') {
    throw new Error(`The downloaded file is not a plausible MP4 (${video.length} bytes)`)
  }
  return video
}

console.log(`Waiting for ${baseUrl} ...`)
await waitForHealth()

const created = await createJob()
console.log(`Created job ${created.id}`)
const job = await waitForJob(created.id)
await checkEvents(job.id)
const video = await downloadVideo(job)

await mkdir(outputDir, { recursive: true })
const videoFile = path.join(outputDir, 'demo.mp4')
await writeFile(videoFile, video)
await writeFile(path.join(outputDir, 'job.json'), `${JSON.stringify(job, null, 2)}\n`)

const megabytes = (video.length / 1024 / 1024).toFixed(1)
console.log(`Done: ${videoFile} (${megabytes} MB, ${job.durationSec?.toFixed(1)} s)`)
console.log(`Providers: ${JSON.stringify(job.providers)}`)
