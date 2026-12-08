import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { loadConfig } from './config'
import { redisConnectionFromUrl } from './queue'
import { assertSafeJobId, jobWorkDir, videoFilePath, videoRelativePath } from './storage'

describe('loadConfig', () => {
  it('runs in demo mode when no API keys are configured', () => {
    const config = loadConfig({})
    expect(config.demoMode).toBe(true)
    expect(config.llm.provider).toBe('mock')
    expect(config.tts.provider).toBe('silent')
    expect(config.images.provider).toBe('gradient')
    expect(config.warnings).toEqual([])
    expect(config.redisUrl).toBe('redis://localhost:6379')
    expect(path.isAbsolute(config.storageDir)).toBe(true)
  })

  it('treats blank values as unset', () => {
    const config = loadConfig({ LLM_API_KEY: '', ELEVENLABS_API_KEY: '   ', MUSIC_VOLUME: '' })
    expect(config.demoMode).toBe(true)
    expect(config.musicVolume).toBe(0.12)
  })

  it('switches to real providers when their keys are present', () => {
    const config = loadConfig({
      LLM_API_KEY: 'llm-key',
      ELEVENLABS_API_KEY: 'tts-key',
      PEXELS_API_KEY: 'img-key',
    })
    expect(config.demoMode).toBe(false)
    expect(config.llm).toMatchObject({ provider: 'openai', baseUrl: 'https://api.openai.com/v1' })
    expect(config.tts.provider).toBe('elevenlabs')
    expect(config.images.provider).toBe('pexels')
  })

  it('lets an explicit mock choice win over a configured key', () => {
    const config = loadConfig({
      LLM_PROVIDER: 'mock',
      LLM_API_KEY: 'llm-key',
      TTS_PROVIDER: 'silent',
      ELEVENLABS_API_KEY: 'tts-key',
      IMAGE_PROVIDER: 'gradient',
      PEXELS_API_KEY: 'img-key',
    })
    expect(config.demoMode).toBe(true)
  })

  it('falls back with a warning when a real provider is requested without its key', () => {
    const config = loadConfig({
      LLM_PROVIDER: 'openai',
      // Copied from .env.example: the official endpoint is useless without a key.
      LLM_BASE_URL: 'https://api.openai.com/v1/',
      TTS_PROVIDER: 'elevenlabs',
      IMAGE_PROVIDER: 'pexels',
    })
    expect(config.demoMode).toBe(true)
    expect(config.warnings).toHaveLength(3)
  })

  it('allows a key-less OpenAI-compatible endpoint when chosen explicitly', () => {
    const config = loadConfig({
      LLM_PROVIDER: 'openai',
      LLM_BASE_URL: 'http://localhost:11434/v1/',
      LLM_MODEL: 'llama3',
    })
    expect(config.llm).toEqual({
      provider: 'openai',
      apiKey: undefined,
      baseUrl: 'http://localhost:11434/v1',
      model: 'llama3',
    })
  })

  it('keeps an absolute STORAGE_DIR as is', () => {
    const absolute = path.resolve('/var/lib/loopsmith')
    expect(loadConfig({ STORAGE_DIR: absolute }).storageDir).toBe(absolute)
  })

  it('rejects invalid values with a readable message', () => {
    expect(() => loadConfig({ LLM_PROVIDER: 'gpt' })).toThrow(/LLM_PROVIDER/)
    expect(() => loadConfig({ MUSIC_VOLUME: '5' })).toThrow(/MUSIC_VOLUME/)
    expect(() => loadConfig({ WORKER_CONCURRENCY: '0' })).toThrow(/WORKER_CONCURRENCY/)
  })
})

describe('redisConnectionFromUrl', () => {
  it('parses host and port with defaults', () => {
    expect(redisConnectionFromUrl('redis://localhost')).toEqual({ host: 'localhost', port: 6379 })
    expect(redisConnectionFromUrl('redis://redis:6380')).toEqual({ host: 'redis', port: 6380 })
  })

  it('parses credentials, database index and TLS', () => {
    expect(redisConnectionFromUrl('rediss://user:p%40ss@cache.example.com:6390/2')).toEqual({
      host: 'cache.example.com',
      port: 6390,
      username: 'user',
      password: 'p@ss',
      db: 2,
      tls: {},
    })
  })

  it('never echoes the URL in error messages', () => {
    expect(() => redisConnectionFromUrl('http://user:secret@host')).toThrow(/redis:\/\//)
    try {
      redisConnectionFromUrl('http://user:secret@host')
    } catch (error) {
      expect(String(error)).not.toContain('secret')
    }
    expect(() => redisConnectionFromUrl('not a url')).toThrow('REDIS_URL is not a valid URL')
    expect(() => redisConnectionFromUrl('redis://localhost/abc')).toThrow(/database/)
  })
})

describe('storage paths', () => {
  it('builds paths inside the storage directory', () => {
    const root = path.resolve('/data')
    expect(videoRelativePath('abc123')).toBe('videos/abc123.mp4')
    expect(videoFilePath(root, 'abc123')).toBe(path.join(root, 'videos', 'abc123.mp4'))
    expect(jobWorkDir(root, 'abc123')).toBe(path.join(root, 'work', 'abc123'))
  })

  it('rejects ids that could escape the storage directory', () => {
    for (const id of ['../etc/passwd', 'a/b', 'a\\b', '', 'a b', '.']) {
      expect(() => assertSafeJobId(id)).toThrow('Invalid job id')
    }
  })
})
