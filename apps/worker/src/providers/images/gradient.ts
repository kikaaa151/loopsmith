import { writeFile } from 'node:fs/promises'

import type { ImageProvider } from '@loopsmith/shared'
import { createGradientPng } from '@loopsmith/video'

/** Key-less stand-in for stock photos: a locally generated gradient, stable per job and scene. */
export function createGradientImages(): ImageProvider {
  return {
    name: 'gradient',
    async fetchImage({ index, seed, outputBasePath, width, height }) {
      const filePath = `${outputBasePath}.png`
      await writeFile(filePath, createGradientPng({ width, height, seed: `${seed}:${index}` }))
      return { filePath, source: 'gradient' }
    },
  }
}
