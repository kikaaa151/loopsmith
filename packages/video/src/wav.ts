import { SAMPLE_RATE } from './constants'

const HEADER_BYTES = 44
const BYTES_PER_SAMPLE = 2

/** A valid 16-bit PCM mono WAV file containing only silence. */
export function createSilentWav(durationSec: number, sampleRate = SAMPLE_RATE): Buffer {
  if (!Number.isFinite(durationSec) || durationSec < 0) {
    throw new RangeError(`durationSec must be a non-negative number, got ${durationSec}`)
  }
  if (!Number.isInteger(sampleRate) || sampleRate <= 0) {
    throw new RangeError(`sampleRate must be a positive integer, got ${sampleRate}`)
  }

  const dataBytes = Math.round(durationSec * sampleRate) * BYTES_PER_SAMPLE
  // Buffer.alloc zero-fills, and zero is silence in signed 16-bit PCM.
  const wav = Buffer.alloc(HEADER_BYTES + dataBytes)

  wav.write('RIFF', 0, 'ascii')
  wav.writeUInt32LE(HEADER_BYTES - 8 + dataBytes, 4)
  wav.write('WAVE', 8, 'ascii')
  wav.write('fmt ', 12, 'ascii')
  wav.writeUInt32LE(16, 16) // fmt chunk size
  wav.writeUInt16LE(1, 20) // PCM
  wav.writeUInt16LE(1, 22) // mono
  wav.writeUInt32LE(sampleRate, 24)
  wav.writeUInt32LE(sampleRate * BYTES_PER_SAMPLE, 28) // byte rate
  wav.writeUInt16LE(BYTES_PER_SAMPLE, 32) // block align
  wav.writeUInt16LE(BYTES_PER_SAMPLE * 8, 34) // bits per sample
  wav.write('data', 36, 'ascii')
  wav.writeUInt32LE(dataBytes, 40)

  return wav
}
