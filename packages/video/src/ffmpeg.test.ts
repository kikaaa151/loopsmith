import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkFfmpeg, FfmpegNotFoundError, probeDurationSec, runFfmpeg } from './ffmpeg'

const missingBinary = join(import.meta.dirname, 'no-such-dir', 'no-such-binary')

/** Runs a Node one-liner in place of ffmpeg, which is all `runFfmpeg` needs to be exercised. */
function runScript(script: string, options: { onProgress?: (ratio: number) => void } = {}) {
  const controller = new AbortController()
  const done = runFfmpeg(process.execPath, ['-e', script], {
    cwd: import.meta.dirname,
    durationSec: 2,
    signal: controller.signal,
    ...options,
  })
  return { done, controller }
}

describe('checkFfmpeg', () => {
  it('explains how to fix a binary that cannot be started', async () => {
    const failure = await checkFfmpeg(missingBinary).catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(FfmpegNotFoundError)
    expect((failure as Error).message).toContain(missingBinary)
    expect((failure as Error).message).toMatch(/Install FFmpeg/)
    expect((failure as Error).message).toContain('FFMPEG_PATH')
  })

  it('does not mistake another program for FFmpeg', async () => {
    await expect(checkFfmpeg(process.execPath)).rejects.toBeInstanceOf(FfmpegNotFoundError)
  })
})

describe('probeDurationSec', () => {
  it('points at FFPROBE_PATH when ffprobe cannot be started', async () => {
    const failure = await probeDurationSec('narration.wav', missingBinary).catch(
      (error: unknown) => error,
    )

    expect(failure).toBeInstanceOf(FfmpegNotFoundError)
    expect((failure as Error).message).toContain('FFPROBE_PATH')
  })
})

describe('runFfmpeg', () => {
  it('reports progress from out_time_us as a monotonic ratio that ends at 1', async () => {
    const ratios: number[] = []
    const lines = [
      'frame=1',
      'out_time_us=N/A',
      'out_time_us=500000',
      'out_time_us=250000',
      'out_time_us=1000000',
      'progress=continue',
      'out_time_us=9000000',
    ]
    const script = `process.stdout.write(${JSON.stringify(lines.join('\n') + '\n')})`

    await runScript(script, { onProgress: (ratio) => ratios.push(ratio) }).done

    expect(ratios).toEqual([0.25, 0.5, 1])
  })

  it('reports completion even when ffmpeg printed no progress at all', async () => {
    const ratios: number[] = []

    await runScript('', { onProgress: (ratio) => ratios.push(ratio) }).done

    expect(ratios).toEqual([1])
  })

  it('fails with the exit code and the end of stderr', async () => {
    const script = `process.stderr.write('x'.repeat(10000) + '\\nNo such filter: boom\\n'); process.exitCode = 3`
    const failure = (await runScript(script).done.catch((error: unknown) => error)) as Error

    expect(failure).toBeInstanceOf(Error)
    expect(failure.message).toMatch(/code 3/)
    expect(failure.message).toMatch(/No such filter: boom$/)
    expect(failure.message.length).toBeLessThan(5000)
  })

  it('kills the process and rejects with the abort reason', async () => {
    const reason = new Error('job cancelled')
    const { done, controller } = runScript('setTimeout(() => {}, 60000)')

    setTimeout(() => controller.abort(reason), 50)

    await expect(done).rejects.toBe(reason)
  })

  it('does not start anything for an already aborted signal', async () => {
    const controller = new AbortController()
    controller.abort()

    await expect(
      runFfmpeg(missingBinary, [], { cwd: '.', durationSec: 1, signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('reports a missing binary as FfmpegNotFoundError', async () => {
    await expect(runFfmpeg(missingBinary, [], { cwd: '.', durationSec: 1 })).rejects.toBeInstanceOf(
      FfmpegNotFoundError,
    )
  })
})
