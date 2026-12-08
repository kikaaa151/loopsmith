import { parseArgs } from 'node:util'

import {
  createJobInputSchema,
  LANGUAGES,
  STAGE_LABELS,
  VIDEO_STYLES,
  type CreateJobInput,
  type JobStage,
} from '@loopsmith/shared'
import { z } from 'zod'

import { bootstrap } from './bootstrap'
import { errorMessage, log } from './logger'
import { runPipeline } from './pipeline'

/** The schema's own defaults, plus a topic so the demo runs without any argument. */
const DEFAULTS = createJobInputSchema.parse({ topic: 'Why the sky is blue' })
const USAGE = [
  'Usage: pnpm demo [--topic <text>] [--style <style>] [--language <code>]',
  `  --topic     what the video is about (default: "${DEFAULTS.topic}")`,
  `  --style     ${VIDEO_STYLES.join(' | ')} (default: ${DEFAULTS.style})`,
  `  --language  ${LANGUAGES.join(' | ')} (default: ${DEFAULTS.language})`,
].join('\n')

/** Progress lines are printed for every new stage and every this many percent in between. */
const PROGRESS_STEP = 10

function exitWithUsage(problem: string): never {
  log.error(problem)
  console.error(USAGE)
  process.exit(1)
}

function parseOptions(args: string[]) {
  try {
    return parseArgs({
      args,
      options: {
        topic: { type: 'string', default: DEFAULTS.topic },
        style: { type: 'string' },
        language: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    }).values
  } catch (error) {
    exitWithUsage(errorMessage(error))
  }
}

function readInput(): CreateJobInput {
  // `pnpm demo -- --topic x` (an npm habit) passes the separator through; it means nothing here.
  const args = process.argv.slice(2)
  if (args[0] === '--') args.shift()

  const options = parseOptions(args)
  if (options.help) {
    console.log(USAGE)
    process.exit(0)
  }
  const input = createJobInputSchema.safeParse(options)
  if (!input.success) exitWithUsage(z.prettifyError(input.error))
  return input.data
}

/** Key-less demo: renders one video with the configured providers, without database or queue. */
async function main(): Promise<void> {
  const input = readInput()
  const { config, providers } = await bootstrap()

  // Ctrl+C aborts the render and lets the pipeline remove its scratch directory.
  const interrupt = new AbortController()
  process.once('SIGINT', () => interrupt.abort(new Error('Interrupted')))

  let lastStage: JobStage | undefined
  let lastProgress = 0
  log.info(`Topic "${input.topic}" (style: ${input.style}, language: ${input.language})`)
  const result = await runPipeline({
    jobId: `demo-${Date.now().toString(36)}`,
    input,
    config,
    providers,
    signal: interrupt.signal,
    onProgress: (stage, progress) => {
      if (stage === lastStage && progress < lastProgress + PROGRESS_STEP) return
      lastStage = stage
      lastProgress = progress
      log.info(`${String(progress).padStart(3)}% ${STAGE_LABELS[stage]}`)
    },
  })

  const { llm, tts, images } = result.providers
  log.info(`100% Done (llm=${llm}, tts=${tts}, images=${images})`)
  log.info(`Video (${result.durationSec.toFixed(1)} s): ${result.videoPath}`)
}

main().catch((error: unknown) => {
  log.error('Demo failed:', error)
  process.exit(1)
})
