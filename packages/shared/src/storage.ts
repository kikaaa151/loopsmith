import { existsSync } from 'node:fs'
import path from 'node:path'

/** Walks up from `start` to the directory containing `pnpm-workspace.yaml` (the monorepo root). */
export function findRepoRoot(start: string = process.cwd()): string | undefined {
  let dir = path.resolve(start)
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) return undefined
    dir = parent
  }
}

/**
 * Web and worker run with different working directories, so a relative STORAGE_DIR is
 * anchored at the monorepo root to make both resolve to the same folder.
 */
export function resolveStorageDir(storageDir: string, cwd: string = process.cwd()): string {
  if (path.isAbsolute(storageDir)) return path.normalize(storageDir)
  return path.resolve(findRepoRoot(cwd) ?? cwd, storageDir)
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
  return `videos/${assertSafeJobId(jobId)}.mp4`
}

export function videoFilePath(storageDir: string, jobId: string): string {
  return path.join(storageDir, 'videos', `${assertSafeJobId(jobId)}.mp4`)
}

/** Scratch directory for the intermediate files of one job. */
export function jobWorkDir(storageDir: string, jobId: string): string {
  return path.join(storageDir, 'work', assertSafeJobId(jobId))
}
