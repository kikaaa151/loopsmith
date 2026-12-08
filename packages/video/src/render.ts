import { rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { buildAss, buildCaptionCues } from './captions'
import { buildRenderCommand } from './command'
import { CAPTIONS_FILE, DEFAULT_FFMPEG_PATH } from './constants'
import { runFfmpeg } from './ffmpeg'
import { buildTimeline } from './timeline'
import type { RenderOptions, RenderResult } from './types'

function assertValidOptions({ scenes, workDir, outputPath, musicVolume }: RenderOptions): void {
  if (scenes.length === 0) throw new Error('renderVideo needs at least one scene')
  if (!workDir || !outputPath) throw new Error('renderVideo needs workDir and outputPath')

  scenes.forEach((scene, index) => {
    if (!scene.imagePath || !scene.audioPath) {
      throw new Error(`Scene ${index + 1} needs both imagePath and audioPath`)
    }
    if (!Number.isFinite(scene.audioDurationSec) || scene.audioDurationSec <= 0) {
      throw new RangeError(
        `Scene ${index + 1}: audioDurationSec must be a positive number, got ${scene.audioDurationSec}`,
      )
    }
  })

  if (musicVolume !== undefined && !(musicVolume >= 0 && musicVolume <= 1)) {
    throw new RangeError(`musicVolume must be between 0 and 1, got ${musicVolume}`)
  }
}

/**
 * Renders the scenes into one vertical 1080x1920 H.264/AAC MP4 with a single ffmpeg run:
 * Ken Burns stills joined by crossfades, burned-in captions, narration and background music.
 */
export async function renderVideo(options: RenderOptions): Promise<RenderResult> {
  assertValidOptions(options)

  // ffmpeg runs inside workDir, where a relative path would silently mean another file.
  const { scenes } = options
  const workDir = resolve(options.workDir)
  const outputPath = resolve(options.outputPath)
  const timeline = buildTimeline(scenes.map((scene) => scene.audioDurationSec))

  const captions = buildAss(buildCaptionCues(scenes, timeline), options.subtitleFont)
  await writeFile(join(workDir, CAPTIONS_FILE), captions, 'utf8')

  const args = buildRenderCommand({
    scenes: scenes.map((scene) => ({
      imagePath: resolve(scene.imagePath),
      audioPath: resolve(scene.audioPath),
    })),
    timeline,
    outputPath,
    musicPath: options.musicPath ? resolve(options.musicPath) : undefined,
    musicVolume: options.musicVolume,
  })

  try {
    await runFfmpeg(options.ffmpegPath ?? DEFAULT_FFMPEG_PATH, args, {
      cwd: workDir,
      durationSec: timeline.totalSec,
      onProgress: options.onProgress,
      signal: options.signal,
    })
  } catch (error) {
    // A failed or aborted run leaves a truncated file that no player can open.
    await rm(outputPath, { force: true }).catch(() => undefined)
    throw error
  }

  return { outputPath, durationSec: timeline.totalSec }
}
