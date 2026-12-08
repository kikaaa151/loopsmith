import { execFile } from 'node:child_process'
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  buildTimeline,
  checkFfmpeg,
  createGradientPng,
  createSilentWav,
  probeDurationSec,
  renderVideo,
} from './index'
import type { RenderScene } from './index'

const execFileAsync = promisify(execFile)

const ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg'
const ffprobePath = process.env.FFPROBE_PATH || 'ffprobe'

const canRun = (run: Promise<unknown>): Promise<boolean> =>
  run.then(
    () => true,
    () => false,
  )
const hasFfmpeg =
  (await canRun(checkFfmpeg(ffmpegPath))) &&
  (await canRun(execFileAsync(ffprobePath, ['-version'])))

interface ProbedStream {
  codec_type: string
  codec_name: string
  width?: number
  height?: number
  pix_fmt?: string
  r_frame_rate?: string
  sample_rate?: string
  channels?: number
}

async function probeStreams(filePath: string): Promise<ProbedStream[]> {
  const { stdout } = await execFileAsync(ffprobePath, [
    '-v',
    'error',
    '-show_streams',
    '-of',
    'json',
    filePath,
  ])
  return (JSON.parse(stdout) as { streams: ProbedStream[] }).streams
}

describe.skipIf(!hasFfmpeg)('renderVideo with a real FFmpeg', () => {
  const narrationSec = [1.1, 0.9, 0.7]
  const texts = [
    'Příliš žluťoučký kůň úpěl {ďábelské} ódy!',
    'Second scene, plain text.',
    'Follow!',
  ]
  let workDir: string
  let scenes: RenderScene[]

  beforeAll(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'loopsmith-video-'))
    scenes = await Promise.all(
      narrationSec.map(async (audioDurationSec, index) => {
        const imagePath = join(workDir, `scene-${index}.png`)
        const audioPath = join(workDir, `scene-${index}.wav`)
        const image = createGradientPng({ width: 540, height: 960, seed: `scene-${index}` })
        await writeFile(imagePath, image)
        await writeFile(audioPath, createSilentWav(audioDurationSec))
        return {
          imagePath,
          audioPath,
          audioDurationSec,
          text: texts[index]!,
          kind: index === 0 ? ('hook' as const) : ('point' as const),
        }
      }),
    )
  })

  afterAll(async () => {
    await rm(workDir, { recursive: true, force: true })
  })

  it('renders a 1080x1920 H.264/AAC MP4 of the planned length', { timeout: 180_000 }, async () => {
    const outputPath = join(workDir, 'out.mp4')
    const totalSec = buildTimeline(narrationSec).totalSec
    const progress: number[] = []

    const result = await renderVideo({
      scenes,
      workDir,
      outputPath,
      ffmpegPath,
      onProgress: (ratio) => progress.push(ratio),
    })

    expect(result).toEqual({ outputPath, durationSec: totalSec })

    const streams = await probeStreams(outputPath)
    const video = streams.find((stream) => stream.codec_type === 'video')
    const audio = streams.find((stream) => stream.codec_type === 'audio')
    expect(video).toMatchObject({
      codec_name: 'h264',
      width: 1080,
      height: 1920,
      pix_fmt: 'yuv420p',
      r_frame_rate: '30/1',
    })
    expect(audio).toMatchObject({ codec_name: 'aac', sample_rate: '44100', channels: 2 })

    const durationSec = await probeDurationSec(outputPath, ffprobePath)
    expect(Math.abs(durationSec - totalSec)).toBeLessThan(0.25)

    expect(progress.length).toBeGreaterThan(0)
    expect(progress).toEqual([...progress].sort((a, b) => a - b))
    expect(progress.at(-1)).toBeGreaterThan(0.99)
    expect(progress.at(-1)).toBeLessThanOrEqual(1)
  })

  it('stops on abort and leaves no partial file behind', { timeout: 60_000 }, async () => {
    const outputPath = join(workDir, 'aborted.mp4')
    const controller = new AbortController()
    const reason = new Error('job cancelled')

    const render = renderVideo({
      scenes,
      workDir,
      outputPath,
      ffmpegPath,
      signal: controller.signal,
      onProgress: () => controller.abort(reason),
    })

    await expect(render).rejects.toBe(reason)
    await expect(stat(outputPath)).rejects.toMatchObject({ code: 'ENOENT' })
  })
})
