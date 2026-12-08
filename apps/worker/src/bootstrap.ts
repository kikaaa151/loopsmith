import { existsSync } from 'node:fs'

import { loadConfig, loadRootEnv, type AppConfig } from '@loopsmith/shared/server'
import { checkFfmpeg, FfmpegNotFoundError } from '@loopsmith/video'

import { log } from './logger'
import { createProviders, type Providers } from './providers'

/** Startup shared by the worker and the demo CLI: configuration, providers and the FFmpeg check. */
export async function bootstrap(): Promise<{ config: AppConfig; providers: Providers }> {
  loadRootEnv()
  const config = loadConfig()
  const providers = createProviders(config)
  log.info(
    `Providers: llm=${providers.llm.name}, tts=${providers.tts.name}, images=${providers.images.name}` +
      (config.demoMode ? ' (demo mode, no API keys needed)' : ''),
  )
  for (const warning of config.warnings) log.warn(warning)

  // A wrong music path would fail every render at the very end; the built-in pad is the fallback.
  if (config.musicPath && !existsSync(config.musicPath)) {
    log.warn(`BACKGROUND_MUSIC_PATH not found (${config.musicPath}) - using the synthesized pad.`)
    config.musicPath = undefined
  }

  // Without FFmpeg every job would fail at the very last step, so stop right away instead.
  try {
    const { version } = await checkFfmpeg(config.ffmpegPath)
    log.info(`FFmpeg ${version}`)
  } catch (error) {
    if (!(error instanceof FfmpegNotFoundError)) throw error
    log.error(error.message)
    process.exit(1)
  }

  return { config, providers }
}
