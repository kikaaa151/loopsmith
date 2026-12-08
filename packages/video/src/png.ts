import { createHash } from 'node:crypto'
import { crc32, deflateSync } from 'node:zlib'

type Rgb = [red: number, green: number, blue: number]

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const LUT_SIZE = 4096

/** Channels in 0..1. */
function hslToRgb(hue: number, saturation: number, lightness: number): Rgb {
  const chroma = saturation * Math.min(lightness, 1 - lightness)
  const channel = (offset: number): number => {
    const k = (offset + hue / 30) % 12
    return lightness - chroma * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  return [channel(0), channel(8), channel(4)]
}

function relativeLuminance(rgb: Rgb): number {
  const [red, green, blue] = rgb.map((c) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  ) as Rgb
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

/**
 * HSL lightness means very different brightness per hue (green looks far brighter than blue),
 * so the lightness is solved for a fixed luminance instead. That keeps the contrast against
 * white captions the same for every seed.
 */
function colourWithLuminance(hue: number, saturation: number, luminance: number): Rgb {
  let low = 0
  let high = 1
  for (let i = 0; i < 16; i++) {
    const mid = (low + high) / 2
    if (relativeLuminance(hslToRgb(hue, saturation, mid)) < luminance) low = mid
    else high = mid
  }
  return hslToRgb(hue, saturation, (low + high) / 2)
}

function buildColourLut(stops: Rgb[]): Uint8Array {
  const lut = new Uint8Array(LUT_SIZE * 3)
  const segments = stops.length - 1
  for (let i = 0; i < LUT_SIZE; i++) {
    const position = (i / (LUT_SIZE - 1)) * segments
    const segment = Math.min(Math.floor(position), segments - 1)
    const from = stops[segment]!
    const to = stops[segment + 1]!
    const mix = position - segment
    for (let c = 0; c < 3; c++) {
      lut[i * 3 + c] = Math.round((from[c]! + (to[c]! - from[c]!) * mix) * 255)
    }
  }
  return lut
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const chunk = Buffer.alloc(typeAndData.length + 8)
  chunk.writeUInt32BE(data.length, 0)
  typeAndData.copy(chunk, 4)
  chunk.writeUInt32BE(crc32(typeAndData), chunk.length - 4)
  return chunk
}

/**
 * A diagonal two- or three-colour gradient as an opaque 8-bit RGB PNG. Palette and angle
 * depend only on `seed`, so the same seed always produces the same picture.
 */
export function createGradientPng(options: {
  width: number
  height: number
  seed: string
}): Buffer {
  const { width, height, seed } = options
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new RangeError(`width and height must be positive integers, got ${width}x${height}`)
  }

  const digest = createHash('sha256').update(seed).digest()
  const unit = (index: number): number => digest.readUInt16BE(index * 2) / 0x10000

  const stopCount = unit(0) < 0.5 ? 2 : 3
  const hueStep = 40 + unit(1) * 40
  // Hues run from green over blue and purple to red-orange; the yellow band is left out
  // because at caption-friendly brightness it turns into a muddy olive.
  const hueStart = 120 + unit(2) * (260 - hueStep * (stopCount - 1))
  const saturation = 0.64 + unit(3) * 0.16
  const darkest = 0.06 + unit(4) * 0.03
  const brightest = 0.17 + unit(5) * 0.05
  const stops = Array.from({ length: stopCount }, (_, i) =>
    colourWithLuminance(
      (hueStart + hueStep * i) % 360,
      saturation,
      darkest + ((brightest - darkest) * i) / (stopCount - 1),
    ),
  )
  const lut = buildColourLut(stops)

  const angle = ((30 + unit(6) * 30) * Math.PI) / 180
  const directionX = Math.cos(angle) * (unit(7) < 0.5 ? 1 : -1)
  const directionY = Math.sin(angle) * (unit(8) < 0.5 ? 1 : -1)
  // Projection of the pixel grid onto the gradient axis, scaled so the two extreme corners
  // land exactly on the first and the last LUT entry.
  const span = Math.abs(directionX) * (width - 1) + Math.abs(directionY) * (height - 1)
  const scale = span === 0 ? 0 : (LUT_SIZE - 1) / span
  const origin =
    (directionX < 0 ? -directionX * (width - 1) : 0) +
    (directionY < 0 ? -directionY * (height - 1) : 0)

  const rowBytes = 1 + width * 3
  const raw = Buffer.alloc(rowBytes * height)
  for (let y = 0; y < height; y++) {
    // Each row starts with filter type 0 (none), already there thanks to the zero fill.
    let offset = y * rowBytes + 1
    const rowStart = origin + y * directionY
    for (let x = 0; x < width; x++) {
      const entry = Math.round((rowStart + x * directionX) * scale) * 3
      raw[offset++] = lut[entry]!
      raw[offset++] = lut[entry + 1]!
      raw[offset++] = lut[entry + 2]!
    }
  }

  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8 // bit depth
  header[9] = 2 // colour type: truecolour RGB
  // compression, filter and interlace methods stay 0

  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}
