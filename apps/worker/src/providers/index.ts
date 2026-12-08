import type { ImageProvider, LlmProvider, TtsProvider } from '@loopsmith/shared'
import type { AppConfig } from '@loopsmith/shared/server'
import { probeDurationSec } from '@loopsmith/video'

import { createGradientImages } from './images/gradient'
import { createPexelsImages } from './images/pexels'
import { createMockLlm } from './llm/mock'
import { createOpenAiLlm } from './llm/openai'
import { createElevenLabsTts } from './tts/elevenlabs'
import { createSilentTts } from './tts/silent'

export interface Providers {
  llm: LlmProvider
  tts: TtsProvider
  images: ImageProvider
  /** Key-less image source used for a scene whenever `images` fails. */
  fallbackImages: ImageProvider
}

// `loadConfig` only selects a keyed provider when its key is set; this guards hand-built configs.
function requireKey(key: string | undefined, name: string): string {
  if (!key) throw new Error(`${name} is required by the selected provider`)
  return key
}

export function createProviders(config: AppConfig): Providers {
  const gradient = createGradientImages()
  return {
    llm:
      config.llm.provider === 'openai'
        ? createOpenAiLlm({
            baseUrl: config.llm.baseUrl,
            model: config.llm.model,
            apiKey: config.llm.apiKey,
          })
        : createMockLlm(),
    tts:
      config.tts.provider === 'elevenlabs'
        ? createElevenLabsTts({
            apiKey: requireKey(config.tts.apiKey, 'ELEVENLABS_API_KEY'),
            voiceId: config.tts.voiceId,
            modelId: config.tts.modelId,
            probeDuration: (filePath) => probeDurationSec(filePath, config.ffprobePath),
          })
        : createSilentTts(),
    images:
      config.images.provider === 'pexels'
        ? createPexelsImages({ apiKey: requireKey(config.images.apiKey, 'PEXELS_API_KEY') })
        : gradient,
    fallbackImages: gradient,
  }
}
