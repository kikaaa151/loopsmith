import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'

const VIDEOS_FOLDER = 'videos'
const WORK_FOLDER = 'work'

/**
 * Walks up from `start` to the directory containing `pnpm-workspace.yaml` (the monorepo root).
 *
 * The `turbopackIgnore` comments in this file tell the Next.js bundler that these runtime
 * paths are not build inputs; without them it copies the whole project into the build output.
 */
export function findRepoRoot(start: string = process.cwd()): string | undefined {
  let dir = path.resolve(/* turbopackIgnore: true */ start)
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) return undefined
    dir = parent
  }
}

/**
 * Web and worker run with different working directories, so relative paths from the
 * configuration (STORAGE_DIR, BACKGROUND_MUSIC_PATH) are anchored at the monorepo root
 * to make both processes resolve them to the same place.
 */
export function resolveFromRepoRoot(target: string, cwd: string = process.cwd()): string {
  if (path.isAbsolute(target)) return path.normalize(target)
  return path.resolve(findRepoRoot(cwd) ?? cwd, target)
}

/**
 * Loads `<repo root>/.env` into `process.env` when it exists (local development).
 * Variables that are already set win, so real environment variables are never overridden.
 */
export function loadRootEnv(cwd: string = process.cwd()): string | undefined {
  const root = findRepoRoot(cwd)
  if (!root) return undefined
  const file = path.join(root, '.env')
  if (!existsSync(file)) return undefined
  process.loadEnvFile(file)
  return file
}

const JOB_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

/** Job ids end up in file paths; reject anything that could escape the storage directory. */
export function assertSafeJobId(jobId: string): string {
  if (!JOB_ID_PATTERN.test(jobId)) throw new Error('Invalid job id')
  return jobId
}

/** Path of a rendered video relative to the storage directory (the value stored in the DB). */
export function videoRelativePath(jobId: string): string {
  return `${VIDEOS_FOLDER}/${assertSafeJobId(jobId)}.mp4`
}

export function videoFilePath(storageDir: string, jobId: string): string {
  return path.join(storageDir, VIDEOS_FOLDER, `${assertSafeJobId(jobId)}.mp4`)
}

/** Scratch directory for the intermediate files of one job. */
export function jobWorkDir(storageDir: string, jobId: string): string {
  return path.join(storageDir, WORK_FOLDER, assertSafeJobId(jobId))
}

/** Creates the folders the two helpers above point into. */
export async function ensureStorageDirs(storageDir: string): Promise<void> {
  for (const folder of [VIDEOS_FOLDER, WORK_FOLDER]) {
    await mkdir(path.join(/* turbopackIgnore: true */ storageDir, folder), { recursive: true })
  }
}
