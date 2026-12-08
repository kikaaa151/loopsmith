import { mkdir, rename, rm } from 'node:fs/promises'
import path from 'node:path'

import {
  scriptToSegments,
  VIDEO_HEIGHT,
  VIDEO_WIDTH,
  type CreateJobInput,
  type ImageRequest,
  type ImageResult,
  type JobStage,
  type ProviderNames,
  type Script,
  type ScriptSegment,
  type TtsResult,
} from '@loopsmith/shared'
import { jobWorkDir, videoFilePath, type AppConfig } from '@loopsmith/shared/server'
import { renderVideo, type RenderScene } from '@loopsmith/video'

import { errorMessage, log } from './logger'
import type { Providers } from './providers'

export interface PipelineOptions {
  /** Names the output file and the scratch directory, and seeds placeholder artwork. */
  jobId: string
  input: CreateJobInput
  config: AppConfig
  providers: Providers
  /** Receives the current stage and the overall progress as a whole number from 0 to 100. */
  onProgress: (stage: JobStage, progress: number) => void
  signal?: AbortSignal
  /** Replaceable so tests can run without FFmpeg. */
  render?: typeof renderVideo
}

export interface PipelineResult {
  script: Script
  /** Absolute path of the finished MP4. */
  videoPath: string
  durationSec: number
  /** The providers that actually produced the video, e.g. `pexels+gradient` after a fallback. */
  providers: ProviderNames
}

/** Slice of the 0-100 progress bar covered by each stage; the caller reports 100 itself. */
const PROGRESS_BANDS = {
  script: [5, 15],
  audio: [15, 40],
  images: [40, 60],
  render: [60, 98],
} as const

/** A failing image source must not sink the whole video: that scene gets the fallback instead. */
async function fetchSceneImage(
  { images, fallbackImages }: Providers,
  request: ImageRequest,
): Promise<ImageResult> {
  try {
    return await images.fetchImage(request)
  } catch (error) {
    if (images === fallbackImages) throw error
    log.warn(
      `Image provider "${images.name}" failed for scene ${request.index + 1}, ` +
        `using "${fallbackImages.name}" instead: ${errorMessage(error)}`,
    )
    return fallbackImages.fetchImage(request)
  }
}

/** `pexels`, `gradient` or `pexels+gradient`: the configured provider first, then any fallback. */
function describeImageSources(sources: string[], primary: string): string {
  return [...new Set(sources)]
    .sort((a, b) => Number(b === primary) - Number(a === primary))
    .join('+')
}

/**
 * Turns a topic into a finished MP4: script, narration and one image per scene, then the render.
 * Knows nothing about the database or the queue, so the CLI and tests can call it directly.
 */
export async function runPipeline(options: PipelineOptions): Promise<PipelineResult> {
  const { jobId, input, config, providers, onProgress, signal, render = renderVideo } = options
  const workDir = jobWorkDir(config.storageDir, jobId)
  const videoPath = videoFilePath(config.storageDir, jobId)

  const report = (stage: keyof typeof PROGRESS_BANDS, ratio: number): void => {
    const [start, end] = PROGRESS_BANDS[stage]
    onProgress(stage, Math.round(start + (end - start) * Math.min(1, Math.max(0, ratio))))
  }

  // A crashed earlier attempt of the same job may have left files behind.
  await rm(workDir, { recursive: true, force: true })
  await mkdir(workDir, { recursive: true })
  try {
    report('script', 0)
    const script = await providers.llm.generateScript(input)
    const segments = scriptToSegments(script)

    report('audio', 0)
    const narrated: { segment: ScriptSegment; audio: TtsResult }[] = []
    for (const [index, segment] of segments.entries()) {
      signal?.throwIfAborted()
      const audio = await providers.tts.synthesize({
        text: segment.text,
        language: input.language,
        outputBasePath: path.join(workDir, `voice-${index}`),
      })
      narrated.push({ segment, audio })
      report('audio', (index + 1) / segments.length)
    }

    report('images', 0)
    const scenes: RenderScene[] = []
    const imageSources: string[] = []
    for (const [index, { segment, audio }] of narrated.entries()) {
      signal?.throwIfAborted()
      const image = await fetchSceneImage(providers, {
        // Without keywords the lookup is undefined and the topic itself becomes the query.
        query: script.keywords[index % script.keywords.length] ?? input.topic,
        index,
        seed: jobId,
        outputBasePath: path.join(workDir, `image-${index}`),
        width: VIDEO_WIDTH,
        height: VIDEO_HEIGHT,
      })
      imageSources.push(image.source)
      scenes.push({
        imagePath: image.filePath,
        audioPath: audio.filePath,
        audioDurationSec: audio.durationSec,
        text: segment.text,
        kind: segment.kind,
      })
      report('images', (index + 1) / narrated.length)
    }

    report('render', 0)
    signal?.throwIfAborted()
    // The renderer gets a folder of its own so its scratch files cannot clash with the assets.
    const renderDir = path.join(workDir, 'render')
    const draftPath = path.join(workDir, 'video.mp4')
    await mkdir(renderDir)
    const { durationSec } = await render({
      scenes,
      workDir: renderDir,
      outputPath: draftPath,
      musicPath: config.musicPath,
      musicVolume: config.musicVolume,
      subtitleFont: config.subtitleFont,
      ffmpegPath: config.ffmpegPath,
      onProgress: (ratio) => report('render', ratio),
      signal,
    })

    // Moved into place only once complete, so the web app can never serve a half-written file.
    await mkdir(path.dirname(videoPath), { recursive: true })
    await rename(draftPath, videoPath)

    return {
      script,
      videoPath,
      durationSec,
      providers: {
        llm: providers.llm.name,
        tts: providers.tts.name,
        images: describeImageSources(imageSources, providers.images.name),
      },
    }
  } finally {
    // Windows can keep fresh files locked for a moment, hence the retries. A leftover folder
    // is harmless, so failing to remove it must neither fail the job nor mask its real error.
    await rm(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(
      (error: unknown) => log.warn(`Could not remove ${workDir}: ${errorMessage(error)}`),
    )
  }
}
