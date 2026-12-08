import { z } from 'zod'

import { JOB_STAGES, JOB_STATUSES, LANGUAGES, VIDEO_STYLES } from './constants'

/** C0 control characters and DEL: PostgreSQL rejects NUL, and a topic is one line of text anyway. */
function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code < 32 || code === 127) return true
  }
  return false
}

/** What the user submits in the UI. */
export const createJobInputSchema = z.object({
  topic: z
    .string()
    .trim()
    .min(3, 'Topic must be at least 3 characters long')
    .max(200, 'Topic must be at most 200 characters long')
    .refine((value) => !hasControlCharacters(value), 'Topic must be a single line of plain text'),
  style: z.enum(VIDEO_STYLES).default('educational'),
  language: z.enum(LANGUAGES).default('en'),
})
export type CreateJobInput = z.infer<typeof createJobInputSchema>

/** Video script: a hook, 3-5 points and a call to action. */
export const scriptSchema = z.object({
  title: z.string().trim().min(1).max(120),
  hook: z.string().trim().min(1).max(300),
  points: z.array(z.string().trim().min(1).max(400)).min(3).max(5),
  cta: z.string().trim().min(1).max(300),
  /** Short English phrases used to search for stock images. */
  keywords: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
})
export type Script = z.infer<typeof scriptSchema>

/** Which provider implementation produced each part of a video (e.g. `mock`, `openai`). */
export const providerNamesSchema = z.object({
  llm: z.string(),
  tts: z.string(),
  images: z.string(),
})
export type ProviderNames = z.infer<typeof providerNamesSchema>

/** Job representation returned by the HTTP API. */
export const jobDtoSchema = z.object({
  id: z.string(),
  topic: z.string(),
  style: z.enum(VIDEO_STYLES),
  language: z.enum(LANGUAGES),
  status: z.enum(JOB_STATUSES),
  stage: z.enum(JOB_STAGES),
  /** 0-100 */
  progress: z.number().int().min(0).max(100),
  script: scriptSchema.nullable(),
  providers: providerNamesSchema.nullable(),
  durationSec: z.number().nullable(),
  /** Relative URL of the rendered MP4, set once the job is completed. */
  videoUrl: z.string().nullable(),
  error: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})
export type JobDto = z.infer<typeof jobDtoSchema>
