import type { Language } from './constants'
import type { CreateJobInput, Script } from './schemas'

/**
 * Every external AI/API service is hidden behind one of these interfaces so the pipeline
 * never depends on a concrete vendor and always has a key-less fallback (demo mode).
 */

export interface LlmProvider {
  readonly name: string
  generateScript(input: CreateJobInput): Promise<Script>
}

export interface TtsRequest {
  text: string
  language: Language
  /** Absolute path without extension; the provider appends the right one (.wav, .mp3). */
  outputBasePath: string
}

export interface TtsResult {
  filePath: string
  durationSec: number
  /** True when the audio is a silent placeholder rather than real speech. */
  silent: boolean
}

export interface TtsProvider {
  readonly name: string
  synthesize(request: TtsRequest): Promise<TtsResult>
}

export interface ImageRequest {
  /** Search phrase describing the wanted picture. */
  query: string
  /** Position of the scene in the video; lets providers vary results between scenes. */
  index: number
  /** Stable seed (e.g. the job id) for deterministic placeholder artwork. */
  seed: string
  /** Absolute path without extension; the provider appends the right one (.png, .jpg). */
  outputBasePath: string
  width: number
  height: number
}

export interface ImageResult {
  filePath: string
  /** Name of the provider that actually produced the file (may differ after a fallback). */
  source: string
  attribution?: string
}

export interface ImageProvider {
  readonly name: string
  fetchImage(request: ImageRequest): Promise<ImageResult>
}
