import { execFile, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { DEFAULT_FFMPEG_PATH, DEFAULT_FFPROBE_PATH } from './constants'

const execFileAsync = promisify(execFile)

const STDERR_TAIL_CHARS = 4000

type Tool = 'ffmpeg' | 'ffprobe'

/** The ffmpeg or ffprobe binary is missing or cannot be run. */
export class FfmpegNotFoundError extends Error {
  constructor(tool: Tool, binaryPath: string, cause: unknown) {
    const envVariable = tool === 'ffmpeg' ? 'FFMPEG_PATH' : 'FFPROBE_PATH'
    const reason = cause instanceof Error ? cause.message : String(cause)
    super(
      `Could not run ${tool} ("${binaryPath}"): ${reason}. ` +
        'Install FFmpeg 6 or newer (https://ffmpeg.org/download.html; for example ' +
        '"apt install ffmpeg", "brew install ffmpeg" or "winget install Gyan.FFmpeg") ' +
        `and make sure ${tool} is on PATH, or set ${envVariable} to the full path of the binary.`,
      { cause },
    )
    this.name = 'FfmpegNotFoundError'
  }
}

/** Node reports a failed spawn with a string code such as ENOENT; exit codes are numbers. */
function isSpawnFailure(error: unknown): boolean {
  return typeof (error as NodeJS.ErrnoException).code === 'string'
}

export async function checkFfmpeg(ffmpegPath = DEFAULT_FFMPEG_PATH): Promise<{ version: string }> {
  const { stdout } = await execFileAsync(ffmpegPath, ['-version'], { windowsHide: true }).catch(
    (error: unknown) => {
      throw new FfmpegNotFoundError('ffmpeg', ffmpegPath, error)
    },
  )
  const version = /^ffmpeg version (\S+)/.exec(stdout)?.[1]
  if (!version) {
    throw new FfmpegNotFoundError('ffmpeg', ffmpegPath, 'it did not answer "-version" like FFmpeg')
  }
  return { version }
}

export async function probeDurationSec(
  filePath: string,
  ffprobePath = DEFAULT_FFPROBE_PATH,
): Promise<number> {
  const args = ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', '-i', filePath]
  const { stdout } = await execFileAsync(ffprobePath, args, { windowsHide: true }).catch(
    (error: unknown) => {
      if (isSpawnFailure(error)) throw new FfmpegNotFoundError('ffprobe', ffprobePath, error)
      const stderr = String((error as { stderr?: unknown }).stderr ?? '').trim()
      throw new Error(`ffprobe could not read "${filePath}": ${stderr || String(error)}`, {
        cause: error,
      })
    },
  )
  const durationSec = Number.parseFloat(stdout)
  if (!Number.isFinite(durationSec)) {
    throw new Error(`ffprobe reported no duration for "${filePath}"`)
  }
  return durationSec
}

export interface RunFfmpegOptions {
  cwd: string
  /** Expected output length; progress is the encoded time divided by it. */
  durationSec: number
  onProgress?: (ratio: number) => void
  signal?: AbortSignal
}

/**
 * Runs ffmpeg to completion. `args` must contain `-progress pipe:1`, which makes ffmpeg print
 * `out_time_us=<microseconds>` lines on stdout.
 */
export function runFfmpeg(
  ffmpegPath: string,
  args: readonly string[],
  { cwd, durationSec, onProgress, signal }: RunFfmpegOptions,
): Promise<void> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted()

    const child = spawn(ffmpegPath, args, {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })

    // SIGKILL because a politely interrupted ffmpeg would still finalise the output file.
    const kill = (): void => void child.kill('SIGKILL')
    signal?.addEventListener('abort', kill, { once: true })

    let stderrTail = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      stderrTail = (stderrTail + chunk).slice(-STDERR_TAIL_CHARS)
    })

    let progress = 0
    createInterface({ input: child.stdout }).on('line', (line) => {
      const outTimeUs = /^out_time_us=(\d+)$/.exec(line)?.[1]
      if (outTimeUs === undefined) return
      const ratio = Math.min(Number(outTimeUs) / (durationSec * 1_000_000), 1)
      if (ratio > progress) {
        progress = ratio
        onProgress?.(ratio)
      }
    })

    child.once('error', (error) => {
      signal?.removeEventListener('abort', kill)
      // Without a pid the process never started; otherwise the error is about a running one.
      reject(child.pid === undefined ? new FfmpegNotFoundError('ffmpeg', ffmpegPath, error) : error)
    })

    child.once('close', (code, killSignal) => {
      signal?.removeEventListener('abort', kill)
      if (signal?.aborted) {
        reject(signal.reason)
      } else if (code === 0) {
        if (progress < 1) onProgress?.(1)
        resolve()
      } else {
        const how = code === null ? `was killed by ${killSignal}` : `exited with code ${code}`
        reject(new Error(`FFmpeg ${how}:\n${stderrTail.trim() || '(no error output)'}`))
      }
    })
  })
}
