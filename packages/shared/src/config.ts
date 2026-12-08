import { z } from 'zod'

import { resolveFromRepoRoot } from './storage'

const DEFAULT_LLM_BASE_URL = 'https://api.openai.com/v1'

const envSchema = z.object({
  DATABASE_URL: z.string().optional(),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  STORAGE_DIR: z.string().default('./data'),

  LLM_PROVIDER: z.enum(['auto', 'openai', 'mock']).default('auto'),
  LLM_API_KEY: z.string().optional(),
  LLM_BASE_URL: z.url().optional(),
  LLM_MODEL: z.string().default('gpt-4o-mini'),

  TTS_PROVIDER: z.enum(['auto', 'elevenlabs', 'silent']).default('auto'),
  ELEVENLABS_API_KEY: z.string().optional(),
  ELEVENLABS_VOICE_ID: z.string().default('21m00Tcm4TlvDq8ikWAM'),
  ELEVENLABS_MODEL_ID: z.string().default('eleven_multilingual_v2'),

  IMAGE_PROVIDER: z.enum(['auto', 'pexels', 'gradient']).default('auto'),
  PEXELS_API_KEY: z.string().optional(),

  FFMPEG_PATH: z.string().default('ffmpeg'),
  FFPROBE_PATH: z.string().default('ffprobe'),
  BACKGROUND_MUSIC_PATH: z.string().optional(),
  MUSIC_VOLUME: z.coerce.number().min(0).max(1).default(0.12),
  SUBTITLE_FONT: z.string().default('DejaVu Sans'),

  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(1),
})

export interface AppConfig {
  /** Undefined when DATABASE_URL is not set (fine for the key-less CLI demo). */
  databaseUrl: string | undefined
  redisUrl: string
  /** Absolute path shared by the web app and the worker. */
  storageDir: string
  llm: { provider: 'openai' | 'mock'; apiKey: string | undefined; baseUrl: string; model: string }
  tts: {
    provider: 'elevenlabs' | 'silent'
    apiKey: string | undefined
    voiceId: string
    modelId: string
  }
  images: { provider: 'pexels' | 'gradient'; apiKey: string | undefined }
  ffmpegPath: string
  ffprobePath: string
  /** Absolute path of the optional background track. */
  musicPath: string | undefined
  musicVolume: number
  subtitleFont: string
  workerConcurrency: number
  /** True when no external API is used at all (mock script, silent audio, gradients). */
  demoMode: boolean
  /** Human readable notes about fallbacks that were applied, meant to be logged at startup. */
  warnings: string[]
}

/**
 * Reads and validates configuration from environment variables.
 *
 * Providers degrade gracefully: asking for a real provider without its API key never
 * fails, it falls back to the built-in mock and records a warning instead.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  // Blank values (e.g. `LLM_API_KEY=` copied from .env.example) count as "not set".
  const defined = Object.fromEntries(
    Object.entries(env).filter(([, value]) => value !== undefined && value.trim() !== ''),
  )
  const parsed = envSchema.safeParse(defined)
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration:\n${z.prettifyError(parsed.error)}`)
  }
  const e = parsed.data
  const warnings: string[] = []

  // A key-less OpenAI-compatible endpoint (Ollama, LM Studio) is valid when chosen explicitly.
  // The official OpenAI URL does not count: it always needs a key, so that case falls back.
  const llmBaseUrl = (e.LLM_BASE_URL ?? DEFAULT_LLM_BASE_URL).replace(/\/+$/, '')
  const llmUsable =
    Boolean(e.LLM_API_KEY) || (e.LLM_PROVIDER === 'openai' && llmBaseUrl !== DEFAULT_LLM_BASE_URL)
  const llmProvider = e.LLM_PROVIDER !== 'mock' && llmUsable ? 'openai' : 'mock'
  if (e.LLM_PROVIDER === 'openai' && llmProvider === 'mock') {
    warnings.push('LLM_PROVIDER=openai but LLM_API_KEY is not set - using the mock script writer.')
  }

  const ttsProvider = e.TTS_PROVIDER !== 'silent' && e.ELEVENLABS_API_KEY ? 'elevenlabs' : 'silent'
  if (e.TTS_PROVIDER === 'elevenlabs' && ttsProvider === 'silent') {
    warnings.push('TTS_PROVIDER=elevenlabs but ELEVENLABS_API_KEY is not set - using silent audio.')
  }

  const imageProvider = e.IMAGE_PROVIDER !== 'gradient' && e.PEXELS_API_KEY ? 'pexels' : 'gradient'
  if (e.IMAGE_PROVIDER === 'pexels' && imageProvider === 'gradient') {
    warnings.push('IMAGE_PROVIDER=pexels but PEXELS_API_KEY is not set - using gradient images.')
  }

  return {
    databaseUrl: e.DATABASE_URL,
    redisUrl: e.REDIS_URL,
    storageDir: resolveFromRepoRoot(e.STORAGE_DIR),
    llm: {
      provider: llmProvider,
      apiKey: e.LLM_API_KEY,
      baseUrl: llmBaseUrl,
      model: e.LLM_MODEL,
    },
    tts: {
      provider: ttsProvider,
      apiKey: e.ELEVENLABS_API_KEY,
      voiceId: e.ELEVENLABS_VOICE_ID,
      modelId: e.ELEVENLABS_MODEL_ID,
    },
    images: { provider: imageProvider, apiKey: e.PEXELS_API_KEY },
    ffmpegPath: e.FFMPEG_PATH,
    ffprobePath: e.FFPROBE_PATH,
    musicPath: e.BACKGROUND_MUSIC_PATH ? resolveFromRepoRoot(e.BACKGROUND_MUSIC_PATH) : undefined,
    musicVolume: e.MUSIC_VOLUME,
    subtitleFont: e.SUBTITLE_FONT,
    workerConcurrency: e.WORKER_CONCURRENCY,
    demoMode: llmProvider === 'mock' && ttsProvider === 'silent' && imageProvider === 'gradient',
    warnings,
  }
}
