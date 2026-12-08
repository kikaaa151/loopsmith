import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { createScratchDir } from '../../test-helpers'
import { createGradientImages } from './gradient'

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

async function render(name: string, index: number, seed: string) {
  const dir = await createScratchDir()
  const result = await createGradientImages().fetchImage({
    query: 'ignored',
    index,
    seed,
    outputBasePath: path.join(dir, name),
    width: 54,
    height: 96,
  })
  return { dir, result, png: await readFile(result.filePath) }
}

describe('gradient images', () => {
  it('writes a PNG of the requested size', async () => {
    const { dir, result, png } = await render('image-0', 0, 'job-1')

    expect(result).toEqual({ filePath: path.join(dir, 'image-0.png'), source: 'gradient' })
    expect([...png.subarray(0, 8)]).toEqual(PNG_SIGNATURE)
    // IHDR is the first chunk: width and height follow its 8-byte chunk header.
    expect(png.readUInt32BE(16)).toBe(54)
    expect(png.readUInt32BE(20)).toBe(96)
  })

  it('is stable for a job and scene, and different between scenes', async () => {
    const first = await render('a', 0, 'job-1')
    const again = await render('b', 0, 'job-1')
    const nextScene = await render('c', 1, 'job-1')

    expect(again.png.equals(first.png)).toBe(true)
    expect(nextScene.png.equals(first.png)).toBe(false)
  })
})
