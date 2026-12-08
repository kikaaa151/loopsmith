import { writeFile } from 'node:fs/promises'

import type { TtsProvider } from '@loopsmith/shared'

import { callApi } from '../http'

export interface ElevenLabsTtsOptions {
  apiKey: string
  voiceId: string
  modelId: string
  /** Measures the real length of the generated audio file, in seconds. */
  probeDuration: (filePath: string) => Promise<number>
}

/** Narration through the ElevenLabs text-to-speech API. */
export function createElevenLabsTts(options: ElevenLabsTtsOptions): TtsProvider {
  const { apiKey, voiceId, modelId, probeDuration } = options
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`

  return {
    name: 'elevenlabs',
    async synthesize({ text, outputBasePath }) {
      const audio = await callApi(
        {
          service: 'ElevenLabs',
          url,
          init: {
            method: 'POST',
            headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json' },
            body: JSON.stringify({ text, model_id: modelId }),
          },
          secret: apiKey,
        },
        async (response) => Buffer.from(await response.arrayBuffer()),
      )
      if (audio.length === 0) throw new Error('ElevenLabs returned an empty audio file')

      const filePath = `${outputBasePath}.mp3`
      await writeFile(filePath, audio)
      return { filePath, durationSec: await probeDuration(filePath), silent: false }
    },
  }
}
