import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { estimateSpeechSeconds } from '@loopsmith/shared'
import { describe, expect, it } from 'vitest'

import { createScratchDir } from '../../test-helpers'
import { createSilentTts } from './silent'

describe('silent TTS', () => {
  it('writes a silent WAV that lasts as long as the text takes to read', async () => {
    const dir = await createScratchDir()
    const text = 'One two three four five six seven eight nine ten.'

    const result = await createSilentTts().synthesize({
      text,
      language: 'en',
      outputBasePath: path.join(dir, 'voice-0'),
    })

    expect(result).toEqual({
      filePath: path.join(dir, 'voice-0.wav'),
      durationSec: estimateSpeechSeconds(text),
      silent: true,
    })
    const wav = await readFile(result.filePath)
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF')
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE')
    const byteRate = wav.readUInt32LE(28)
    const dataBytes = wav.readUInt32LE(40)
    expect(dataBytes / byteRate).toBeCloseTo(result.durationSec, 3)
    expect(wav.subarray(44).every((byte) => byte === 0)).toBe(true)
  })
})
