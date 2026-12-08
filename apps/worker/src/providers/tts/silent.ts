import { writeFile } from 'node:fs/promises'

import { estimateSpeechSeconds, type TtsProvider } from '@loopsmith/shared'
import { createSilentWav } from '@loopsmith/video'

/** Key-less stand-in for a voice: silence lasting as long as the text takes to read. */
export function createSilentTts(): TtsProvider {
  return {
    name: 'silent',
    async synthesize({ text, outputBasePath }) {
      const durationSec = estimateSpeechSeconds(text)
      const filePath = `${outputBasePath}.wav`
      await writeFile(filePath, createSilentWav(durationSec))
      return { filePath, durationSec, silent: true }
    },
  }
}
