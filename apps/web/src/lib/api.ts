import { jobDtoSchema, type CreateJobInput, type JobDto } from '@loopsmith/shared'
import { z } from 'zod'

import { apiErrorSchema, type ApiIssue } from './api-error'

/** The API answered with an error status. */
export class ApiError extends Error {
  readonly status: number
  readonly issues: ApiIssue[]

  constructor(status: number, message: string, issues: ApiIssue[] = []) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.issues = issues
  }
}

async function request<T>(schema: z.ZodType<T>, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init)
  const body: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    const failure = apiErrorSchema.safeParse(body)
    throw failure.success
      ? new ApiError(response.status, failure.data.error, failure.data.issues)
      : new ApiError(response.status, `Request failed with status ${response.status}`)
  }
  return schema.parse(body)
}

export function fetchJobs(signal?: AbortSignal): Promise<JobDto[]> {
  return request(z.array(jobDtoSchema), '/api/jobs', { signal })
}

export function fetchJob(id: string, signal?: AbortSignal): Promise<JobDto> {
  return request(jobDtoSchema, `/api/jobs/${id}`, { signal })
}

export function createJob(input: CreateJobInput): Promise<JobDto> {
  return request(jobDtoSchema, '/api/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
}

/** Reads the payload of a `job` server-sent event; `undefined` when it is not a job. */
export function parseJobEvent(data: string): JobDto | undefined {
  try {
    return jobDtoSchema.parse(JSON.parse(data))
  } catch {
    return undefined
  }
}
