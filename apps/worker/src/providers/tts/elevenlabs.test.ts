import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { inspect } from 'node:util'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { createScratchDir } from '../../test-helpers'
import { createElevenLabsTts } from './elevenlabs'

const API_KEY = 'xi-test-secret'

function createTts() {
  const probeDuration = vi.fn(async (_filePath: string) => 2.5)
  const tts = createElevenLabsTts({
    apiKey: API_KEY,
    voiceId: 'voice 1',
    modelId: 'eleven_multilingual_v2',
    probeDuration,
  })
  return { tts, probeDuration }
}

function stubFetch(response: Response) {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response)
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ElevenLabs TTS', () => {
  it('stores the returned mp3 and measures its duration', async () => {
    const dir = await createScratchDir()
    const audio = [0x49, 0x44, 0x33, 1, 2, 3]
    const fetchMock = stubFetch(new Response(new Uint8Array(audio)))
    const { tts, probeDuration } = createTts()

    const result = await tts.synthesize({
      text: 'Hello there.',
      language: 'en',
      outputBasePath: path.join(dir, 'voice-0'),
    })

    const filePath = path.join(dir, 'voice-0.mp3')
    expect(result).toEqual({ filePath, durationSec: 2.5, silent: false })
    expect([...(await readFile(filePath))]).toEqual(audio)
    expect(probeDuration).toHaveBeenCalledWith(filePath)

    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(String(url)).toBe(
      'https://api.elevenlabs.io/v1/text-to-speech/voice%201?output_format=mp3_44100_128',
    )
    expect(init?.method).toBe('POST')
    expect(new Headers(init?.headers).get('xi-api-key')).toBe(API_KEY)
    expect(JSON.parse(String(init?.body))).toEqual({
      text: 'Hello there.',
      model_id: 'eleven_multilingual_v2',
    })
  })

  it('fails with a clear error that hides the API key', async () => {
    const dir = await createScratchDir()
    stubFetch(
      new Response(`{"detail":{"status":"invalid_api_key","message":"Bad key ${API_KEY}"}}`, {
        status: 401,
      }),
    )
    const { tts, probeDuration } = createTts()

    const error: unknown = await tts
      .synthesize({ text: 'Hello.', language: 'en', outputBasePath: path.join(dir, 'voice-0') })
      .catch((reason: unknown) => reason)

    expect(error).toBeInstanceOf(Error)
    expect(inspect(error)).toContain('ElevenLabs request failed: HTTP 401: ')
    expect(inspect(error)).not.toContain(API_KEY)
    expect(probeDuration).not.toHaveBeenCalled()
    expect(existsSync(path.join(dir, 'voice-0.mp3'))).toBe(false)
  })

  it('rejects an empty audio response', async () => {
    const dir = await createScratchDir()
    stubFetch(new Response(new Uint8Array()))
    const { tts } = createTts()

    await expect(
      tts.synthesize({ text: 'Hello.', language: 'en', outputBasePath: path.join(dir, 'voice-0') }),
    ).rejects.toThrow('ElevenLabs returned an empty audio file')
  })
})
