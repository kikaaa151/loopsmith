import { crc32, inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { createGradientPng } from './png'

interface Chunk {
  type: string
  data: Buffer
}

/** Walks the chunk list and verifies every CRC on the way. */
function readChunks(png: Buffer): Chunk[] {
  const chunks: Chunk[] = []
  let offset = 8
  while (offset < png.length) {
    const length = png.readUInt32BE(offset)
    const typeAndData = png.subarray(offset + 4, offset + 8 + length)
    expect(png.readUInt32BE(offset + 8 + length)).toBe(crc32(typeAndData))
    chunks.push({ type: typeAndData.toString('ascii', 0, 4), data: typeAndData.subarray(4) })
    offset += 12 + length
  }
  return chunks
}

/** RGB triples of all pixels, each channel in 0..1. */
function readPixels(png: Buffer, width: number, height: number): number[][] {
  const raw = inflateSync(readChunks(png)[1]!.data)
  const rowBytes = 1 + width * 3
  expect(raw.length).toBe(rowBytes * height)

  const pixels: number[][] = []
  for (let y = 0; y < height; y++) {
    expect(raw[y * rowBytes]).toBe(0) // filter type: none
    for (let x = 0; x < width; x++) {
      const offset = y * rowBytes + 1 + x * 3
      pixels.push([raw[offset]! / 255, raw[offset + 1]! / 255, raw[offset + 2]! / 255])
    }
  }
  return pixels
}

function relativeLuminance(rgb: number[]): number {
  const [red, green, blue] = rgb.map((c) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  )
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!
}

describe('createGradientPng', () => {
  it('starts with the PNG signature and an IHDR carrying the dimensions', () => {
    const png = createGradientPng({ width: 1080, height: 1920, seed: 'job-1:0' })

    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(png.readUInt32BE(8)).toBe(13)
    expect(png.toString('ascii', 12, 16)).toBe('IHDR')
    expect(png.readUInt32BE(16)).toBe(1080)
    expect(png.readUInt32BE(20)).toBe(1920)
    expect(png[24]).toBe(8) // bit depth
    expect(png[25]).toBe(2) // colour type: RGB
  })

  it('is a complete PNG with valid checksums and one scanline per row', () => {
    const png = createGradientPng({ width: 36, height: 64, seed: 'structure' })

    expect(readChunks(png).map((chunk) => chunk.type)).toEqual(['IHDR', 'IDAT', 'IEND'])
    expect(readPixels(png, 36, 64)).toHaveLength(36 * 64)
  })

  it('produces the same bytes for the same seed and different ones for another seed', () => {
    const options = { width: 90, height: 160 }
    const first = createGradientPng({ ...options, seed: 'Příliš žluťoučký kůň' })
    const again = createGradientPng({ ...options, seed: 'Příliš žluťoučký kůň' })
    const other = createGradientPng({ ...options, seed: 'another topic' })

    expect(first.equals(again)).toBe(true)
    expect(first.equals(other)).toBe(false)
  })

  it('is a real gradient that stays dark enough for white captions', () => {
    for (const seed of ['a', 'b', 'c', 'job-7:3', 'Proč je nebe modré?', '']) {
      const luminances = readPixels(createGradientPng({ width: 36, height: 64, seed }), 36, 64).map(
        relativeLuminance,
      )
      const brightest = Math.max(...luminances)

      // WCAG contrast of white text on the brightest spot stays above 3.5:1.
      expect(1.05 / (brightest + 0.05)).toBeGreaterThan(3.5)
      expect(brightest - Math.min(...luminances)).toBeGreaterThan(0.05)
    }
  })

  it('rejects dimensions a PNG cannot have', () => {
    expect(() => createGradientPng({ width: 0, height: 10, seed: 'x' })).toThrow(RangeError)
    expect(() => createGradientPng({ width: 10, height: 1.5, seed: 'x' })).toThrow(RangeError)
  })
})
