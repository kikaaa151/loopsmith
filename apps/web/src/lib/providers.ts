import type { ProviderNames } from '@loopsmith/shared'

interface ProviderPart {
  key: keyof ProviderNames
  label: string
  /** Name of the built-in provider that needs no API key. */
  placeholder: string
  /** What that provider produces, worded to fit into a sentence. */
  placeholderLabel: string
  /** Environment variable that switches this part to the real provider. */
  apiKey: string
}

/** The replaceable parts of the pipeline, in the order they run. */
export const PROVIDER_PARTS: readonly ProviderPart[] = [
  {
    key: 'llm',
    label: 'Script',
    placeholder: 'mock',
    placeholderLabel: 'a mock script',
    apiKey: 'LLM_API_KEY',
  },
  {
    key: 'tts',
    label: 'Voice-over',
    placeholder: 'silent',
    placeholderLabel: 'silent audio',
    apiKey: 'ELEVENLABS_API_KEY',
  },
  {
    key: 'images',
    label: 'Images',
    placeholder: 'gradient',
    placeholderLabel: 'gradient images',
    apiKey: 'PEXELS_API_KEY',
  },
]
