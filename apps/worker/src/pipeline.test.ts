import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

import type { ImageProvider, ImageRequest, JobStage, Script } from '@loopsmith/shared'
import { jobWorkDir, loadConfig, videoFilePath } from '@loopsmith/shared/server'
import type { RenderOptions } from '@loopsmith/video'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { runPipeline, type PipelineOptions } from './pipeline'
import type { Providers } from './providers'
import { createScratchDir } from './test-helpers'

const JOB_ID = 'job-1'
const input = { topic: 'Black holes', style: 'educational', language: 'en' } as const
const script: Script = {
  title: 'Black holes',
  hook: 'Hook line.',
  points: ['Point one.', 'Point two.', 'Point three.'],
  cta: 'Call to action.',
  keywords: ['galaxy', 'telescope'],
}

/** An image provider that writes a tiny file, or fails for the given scene indexes. */
function fakeImages(name: string, extension: string, failingScenes: number[] = []) {
  const requests: ImageRequest[] = []
  const provider: ImageProvider = {
    name,
    async fetchImage(request) {
      requests.push(request)
      if (failingScenes.includes(request.index)) throw new Error(`${name} is unavailable`)
      const filePath = `${request.outputBasePath}.${extension}`
      await writeFile(filePath, name)
      return { filePath, source: name }
    },
  }
  return { provider, requests }
}

function fakeProviders(overrides: Partial<Providers> = {}): Providers {
  const gradient = fakeImages('gradient', 'png').provider
  return {
    llm: { name: 'fake-llm', generateScript: async () => script },
    tts: {
      name: 'fake-tts',
      async synthesize({ outputBasePath }) {
        const filePath = `${outputBasePath}.wav`
        await writeFile(filePath, 'audio')
        return { filePath, durationSec: 2, silent: true }
      },
    },
    images: gradient,
    fallbackImages: gradient,
    ...overrides,
  }
}

async function fakeRender({ outputPath, onProgress }: RenderOptions) {
  onProgress?.(0.5)
  await writeFile(outputPath, 'mp4')
  onProgress?.(1)
  return { outputPath, durationSec: 12.5 }
}

async function setup() {
  const storageDir = await createScratchDir()
  const progress: [JobStage, number][] = []
  const run = (options: Partial<PipelineOptions> = {}) =>
    runPipeline({
      jobId: JOB_ID,
      input,
      config: loadConfig({ STORAGE_DIR: storageDir }),
      providers: fakeProviders(),
      onProgress: (stage, value) => progress.push([stage, value]),
      render: fakeRender,
      ...options,
    })
  return {
    run,
    progress,
    workDir: jobWorkDir(storageDir, JOB_ID),
    videoPath: videoFilePath(storageDir, JOB_ID),
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('runPipeline', () => {
  it('produces the video, reports what made it and removes the work directory', async () => {
    const { run, workDir, videoPath } = await setup()

    const result = await run()

    expect(result).toEqual({
      script,
      videoPath,
      durationSec: 12.5,
      providers: { llm: 'fake-llm', tts: 'fake-tts', images: 'gradient' },
    })
    expect(path.isAbsolute(result.videoPath)).toBe(true)
    expect(await readFile(videoPath, 'utf8')).toBe('mp4')
    expect(existsSync(workDir)).toBe(false)
  })

  it('reports progress stage by stage inside the agreed bands', async () => {
    const { run, progress } = await setup()

    await run()

    expect(progress).toEqual([
      ['script', 5],
      ['audio', 15],
      ['audio', 20],
      ['audio', 25],
      ['audio', 30],
      ['audio', 35],
      ['audio', 40],
      ['images', 40],
      ['images', 44],
      ['images', 48],
      ['images', 52],
      ['images', 56],
      ['images', 60],
      ['render', 60],
      ['render', 79],
      ['render', 98],
    ])
  })

  it('hands the renderer one scene per segment and a draft path inside the work directory', async () => {
    const { run, workDir, videoPath } = await setup()
    const signal = new AbortController().signal
    const render = vi.fn(async (options: RenderOptions) => {
      // The assets must exist while FFmpeg runs, and the final file must not exist yet.
      for (const scene of options.scenes) {
        expect(existsSync(scene.imagePath)).toBe(true)
        expect(existsSync(scene.audioPath)).toBe(true)
      }
      expect(existsSync(options.workDir)).toBe(true)
      expect(existsSync(videoPath)).toBe(false)
      return fakeRender(options)
    })

    await run({ render, signal })

    const options = render.mock.calls[0]?.[0]
    expect(
      options?.scenes.map(({ kind, text, audioDurationSec }) => [kind, text, audioDurationSec]),
    ).toEqual([
      ['hook', 'Hook line.', 2],
      ['point', 'Point one.', 2],
      ['point', 'Point two.', 2],
      ['point', 'Point three.', 2],
      ['cta', 'Call to action.', 2],
    ])
    expect(path.dirname(options?.outputPath ?? '')).toBe(workDir)
    expect(options).toMatchObject({ musicVolume: 0.12, subtitleFont: 'DejaVu Sans', signal })
  })

  it('searches one image per scene, cycling through the keywords', async () => {
    const { run } = await setup()
    const images = fakeImages('stock', 'jpg')

    await run({ providers: fakeProviders({ images: images.provider }) })

    expect(images.requests.map(({ query, index }) => [query, index])).toEqual([
      ['galaxy', 0],
      ['telescope', 1],
      ['galaxy', 2],
      ['telescope', 3],
      ['galaxy', 4],
    ])
    expect(images.requests[0]).toMatchObject({ seed: JOB_ID, width: 1080, height: 1920 })
  })

  it('searches by topic when the script has no keywords', async () => {
    const { run } = await setup()
    const images = fakeImages('stock', 'jpg')
    const llm = { name: 'fake-llm', generateScript: async () => ({ ...script, keywords: [] }) }

    await run({ providers: fakeProviders({ llm, images: images.provider }) })

    expect(new Set(images.requests.map(({ query }) => query))).toEqual(new Set(['Black holes']))
  })

  it('replaces a failing image with the fallback for that scene only', async () => {
    const { run } = await setup()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const render = vi.fn(fakeRender)
    const images = fakeImages('stock', 'jpg', [0])

    const result = await run({ providers: fakeProviders({ images: images.provider }), render })

    expect(result.providers.images).toBe('stock+gradient')
    const extensions = render.mock.calls[0]?.[0].scenes.map((scene) =>
      path.extname(scene.imagePath),
    )
    expect(extensions).toEqual(['.png', '.jpg', '.jpg', '.jpg', '.jpg'])
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.join(' ')).toContain('stock is unavailable')
  })

  it('names only the fallback when every image had to be replaced', async () => {
    const { run } = await setup()
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const images = fakeImages('stock', 'jpg', [0, 1, 2, 3, 4])

    const result = await run({ providers: fakeProviders({ images: images.provider }) })

    expect(result.providers.images).toBe('gradient')
  })

  it('does not retry a failing image provider with itself', async () => {
    const { run } = await setup()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const images = fakeImages('gradient', 'png', [0])

    await expect(
      run({
        providers: fakeProviders({ images: images.provider, fallbackImages: images.provider }),
      }),
    ).rejects.toThrow('gradient is unavailable')
    expect(images.requests).toHaveLength(1)
    expect(warn).not.toHaveBeenCalled()
  })

  it('cleans up and leaves no video behind when narration fails', async () => {
    const { run, workDir, videoPath } = await setup()
    const tts = { name: 'fake-tts', synthesize: () => Promise.reject(new Error('TTS is down')) }

    await expect(run({ providers: fakeProviders({ tts }) })).rejects.toThrow('TTS is down')
    expect(existsSync(workDir)).toBe(false)
    expect(existsSync(videoPath)).toBe(false)
  })

  it('cleans up and leaves no video behind when rendering fails halfway', async () => {
    const { run, workDir, videoPath } = await setup()
    const render = async ({ outputPath }: RenderOptions) => {
      await writeFile(outputPath, 'half an mp4')
      throw new Error('FFmpeg exited with code 1')
    }

    await expect(run({ render })).rejects.toThrow('FFmpeg exited with code 1')
    expect(existsSync(workDir)).toBe(false)
    expect(existsSync(videoPath)).toBe(false)
  })

  it('starts from an empty work directory after a crashed attempt', async () => {
    const { run, workDir } = await setup()
    const leftover = path.join(workDir, 'leftover.txt')
    await mkdir(workDir, { recursive: true })
    await writeFile(leftover, 'from a crashed attempt')
    const render = vi.fn(async (options: RenderOptions) => {
      expect(existsSync(leftover)).toBe(false)
      return fakeRender(options)
    })

    await run({ render })

    expect(render).toHaveBeenCalledTimes(1)
  })

  it('stops before the next step once the signal is aborted', async () => {
    const { run } = await setup()
    const controller = new AbortController()
    const synthesize = vi.fn()
    const llm = {
      name: 'fake-llm',
      async generateScript() {
        controller.abort(new Error('Cancelled'))
        return script
      },
    }

    await expect(
      run({
        providers: fakeProviders({ llm, tts: { name: 'fake-tts', synthesize } }),
        signal: controller.signal,
      }),
    ).rejects.toThrow('Cancelled')
    expect(synthesize).not.toHaveBeenCalled()
  })
})
