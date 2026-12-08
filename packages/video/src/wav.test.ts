import { describe, expect, it } from 'vitest'
import { createSilentWav } from './wav'

describe('createSilentWav', () => {
  it('writes a canonical 44-byte PCM header', () => {
    const wav = createSilentWav(1.5)
    const dataBytes = 1.5 * 44100 * 2

    expect(wav.toString('ascii', 0, 4)).toBe('RIFF')
    expect(wav.readUInt32LE(4)).toBe(wav.length - 8)
    expect(wav.toString('ascii', 8, 16)).toBe('WAVEfmt ')
    expect(wav.readUInt32LE(16)).toBe(16)
    expect(wav.readUInt16LE(20)).toBe(1) // PCM
    expect(wav.readUInt16LE(22)).toBe(1) // mono
    expect(wav.readUInt32LE(24)).toBe(44100)
    expect(wav.readUInt32LE(28)).toBe(88200) // byte rate
    expect(wav.readUInt16LE(32)).toBe(2) // block align
    expect(wav.readUInt16LE(34)).toBe(16) // bits per sample
    expect(wav.toString('ascii', 36, 40)).toBe('data')
    expect(wav.readUInt32LE(40)).toBe(dataBytes)
    expect(wav.length).toBe(44 + dataBytes)
  })

  it('contains only silence', () => {
    const samples = createSilentWav(0.1).subarray(44)
    expect(samples.every((byte) => byte === 0)).toBe(true)
  })

  it('honours a custom sample rate and rounds to whole samples', () => {
    const wav = createSilentWav(0.2501, 8000)
    expect(wav.readUInt32LE(24)).toBe(8000)
    expect(wav.readUInt32LE(28)).toBe(16000)
    expect(wav.readUInt32LE(40)).toBe(2001 * 2)
  })

  it('rejects durations and sample rates that cannot be encoded', () => {
    expect(() => createSilentWav(-1)).toThrow(RangeError)
    expect(() => createSilentWav(Number.NaN)).toThrow(RangeError)
    expect(() => createSilentWav(1, 0)).toThrow(RangeError)
  })
})
