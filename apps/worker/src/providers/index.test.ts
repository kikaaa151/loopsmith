import { loadConfig } from '@loopsmith/shared/server'
import { describe, expect, it } from 'vitest'

import { createProviders } from './index'

function namesOf(env: Record<string, string>) {
  const { llm, tts, images, fallbackImages } = createProviders(loadConfig(env))
  return [llm.name, tts.name, images.name, fallbackImages.name]
}

describe('createProviders', () => {
  it('uses the key-less providers in demo mode', () => {
    expect(namesOf({})).toEqual(['mock', 'silent', 'gradient', 'gradient'])
  })

  it('uses the real providers when their keys are configured', () => {
    expect(
      namesOf({ LLM_API_KEY: 'llm-key', ELEVENLABS_API_KEY: 'tts-key', PEXELS_API_KEY: 'img-key' }),
    ).toEqual(['openai', 'elevenlabs', 'pexels', 'gradient'])
  })

  it('chooses each provider on its own', () => {
    expect(namesOf({ PEXELS_API_KEY: 'img-key' })).toEqual(['mock', 'silent', 'pexels', 'gradient'])
    expect(namesOf({ LLM_PROVIDER: 'openai', LLM_BASE_URL: 'http://localhost:11434/v1' })).toEqual([
      'openai',
      'silent',
      'gradient',
      'gradient',
    ])
  })

  it('refuses a keyed provider without its key', () => {
    const config = loadConfig({})

    expect(() =>
      createProviders({ ...config, tts: { ...config.tts, provider: 'elevenlabs' } }),
    ).toThrow('ELEVENLABS_API_KEY')
    expect(() =>
      createProviders({ ...config, images: { ...config.images, provider: 'pexels' } }),
    ).toThrow('PEXELS_API_KEY')
  })
})
