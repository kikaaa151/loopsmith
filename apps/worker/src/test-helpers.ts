import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import path from 'node:path'

import { onTestFinished } from 'vitest'

// Kept inside the package (and out of git through node_modules) instead of the OS temp folder.
const SCRATCH_ROOT = path.resolve(import.meta.dirname, '../node_modules/.cache/worker-tests')

/** Creates an empty directory that is removed again when the current test finishes. */
export async function createScratchDir(): Promise<string> {
  await mkdir(SCRATCH_ROOT, { recursive: true })
  const dir = await mkdtemp(path.join(SCRATCH_ROOT, 'run-'))
  onTestFinished(() => rm(dir, { recursive: true, force: true }))
  return dir
}
