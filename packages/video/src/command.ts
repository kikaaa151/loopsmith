import {
  CAPTIONS_FILE,
  DEFAULT_MUSIC_VOLUME,
  FPS,
  LEAD_IN_SEC,
  SAMPLE_RATE,
  TRANSITION_SEC,
  VIDEO_HEIGHT,
  VIDEO_WIDTH,
} from './constants'
import type { Timeline } from './timeline'
import type { RenderScene } from './types'

export interface RenderCommandOptions {
  scenes: readonly Pick<RenderScene, 'imagePath' | 'audioPath'>[]
  /** From `buildTimeline`, for the same scenes. */
  timeline: Timeline
  outputPath: string
  musicPath?: string
  /** Default 0.12; 0 leaves the music out of the graph. */
  musicVolume?: number
}

const TRANSITIONS = ['fade', 'slideleft', 'smoothup', 'circleopen'] as const

const ZOOM_AMOUNT = 0.1
/**
 * zoompan places its crop window on whole source pixels, which shows as jitter in a slow zoom.
 * Zooming into a 2x enlarged still shrinks those steps to half an output pixel.
 */
const ZOOM_PRESCALE = 2

const MUSIC_FADE_IN_SEC = 0.8
const MUSIC_FADE_OUT_SEC = 1.2

const AUDIO_FORMAT = `aformat=sample_fmts=fltp:sample_rates=${SAMPLE_RATE}:channel_layouts=stereo`

/** A major add9, in a register that phone speakers can still reproduce. */
const PAD_PARTIALS = [
  { hz: 220, gain: 0.26, tremoloHz: 0.11 },
  { hz: 277.18, gain: 0.2, tremoloHz: 0.07 },
  { hz: 329.63, gain: 0.2, tremoloHz: 0.13 },
  { hz: 493.88, gain: 0.12, tremoloHz: 0.05 },
]

/** Six decimals are far finer than one frame or one audio sample and never print an exponent. */
function formatSec(seconds: number): string {
  return String(Number(seconds.toFixed(6)))
}

function sceneVideoFilter(index: number, clipSec: number): string {
  const frames = Math.round(clipSec * FPS)
  const ramp = `${ZOOM_AMOUNT}*on/${Math.max(frames - 1, 1)}`
  // Alternating the direction lets one scene hand its zoom level over to the next.
  const zoom = index % 2 === 0 ? `1+${ramp}` : `${1 + ZOOM_AMOUNT}-${ramp}`
  return [
    // Cover-fit. Cropping to 9:16 before scaling enlarges only the visible part; the other
    // order keeps a whole enlarged landscape photo in memory until its scene is rendered.
    `[${index}:v]crop=w='min(iw,ih*${VIDEO_WIDTH}/${VIDEO_HEIGHT})'` +
      `:h='min(ih,iw*${VIDEO_HEIGHT}/${VIDEO_WIDTH})'`,
    // Stills arrive as full-range RGB or JPEG YUV. Limited-range BT.709 is what players
    // assume for HD video, and one common colour space keeps the crossfades clean.
    `scale=${VIDEO_WIDTH * ZOOM_PRESCALE}:${VIDEO_HEIGHT * ZOOM_PRESCALE}` +
      ':out_color_matrix=bt709:out_range=tv',
    `zoompan=z='${zoom}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'` +
      `:d=${frames}:s=${VIDEO_WIDTH}x${VIDEO_HEIGHT}:fps=${FPS}`,
    'setsar=1',
    // xfade cannot work on subsampled chroma and would convert every frame to 4:4:4 itself,
    // so the scenes are prepared in 4:4:4 and subsampled once, after the captions.
    `format=yuv444p[v${index}]`,
  ].join(',')
}

/**
 * Four quiet sine partials, each swelling at its own slow rate. Both channels play the same
 * tones and differ only in tremolo phase: the pad drifts in stereo but never cancels in mono.
 */
function ambientPad(durationSec: number): string {
  const channel = (phase: number): string =>
    PAD_PARTIALS.map(
      ({ hz, gain, tremoloHz }, index) =>
        `${gain}*sin(2*PI*${hz}*t)*(0.75+0.25*sin(2*PI*${tremoloHz}*t+${index + phase}))`,
    ).join('+')
  return [
    `aevalsrc=exprs='${channel(0)}|${channel(2)}':s=${SAMPLE_RATE}:d=${formatSec(durationSec)}`,
    'lowpass=f=400',
  ].join(',')
}

/**
 * Arguments for the single ffmpeg run that renders the whole video. Inputs are all scene
 * images, then all scene narrations, then the music track if there is one. ffmpeg has to run
 * in the directory that holds `captions.ass`.
 */
export function buildRenderCommand(options: RenderCommandOptions): string[] {
  const { scenes, timeline, outputPath, musicPath } = options
  const musicVolume = options.musicVolume ?? DEFAULT_MUSIC_VOLUME
  const sceneCount = scenes.length
  if (sceneCount === 0 || sceneCount !== timeline.scenes.length) {
    throw new Error('The timeline must describe the same, non-empty list of scenes')
  }

  const filters: string[] = []

  let video = 'v0'
  timeline.scenes.forEach((timing, index) => {
    filters.push(sceneVideoFilter(index, timing.clipSec))
    if (index === 0) return
    const transition = TRANSITIONS[(index - 1) % TRANSITIONS.length]
    filters.push(
      `[${video}][v${index}]xfade=transition=${transition}:duration=${TRANSITION_SEC}` +
        `:offset=${formatSec(timing.startSec)}[x${index}]`,
    )
    video = `x${index}`
  })
  filters.push(`[${video}]ass=${CAPTIONS_FILE},format=yuv420p[vout]`)

  timeline.scenes.forEach((timing, index) => {
    const slot = formatSec(timing.slotSec)
    filters.push(
      [
        `[${sceneCount + index}:a]${AUDIO_FORMAT}`,
        ...(index === 0 ? [`adelay=${Math.round(LEAD_IN_SEC * 1000)}:all=1`] : []),
        `apad=whole_dur=${slot}`,
        `atrim=end=${slot}[a${index}]`,
      ].join(','),
    )
  })
  let audio = 'a0'
  if (sceneCount > 1) {
    const segments = scenes.map((_, index) => `[a${index}]`).join('')
    filters.push(`${segments}concat=n=${sceneCount}:v=0:a=1[narration]`)
    audio = 'narration'
  }

  const withMusic = musicVolume > 0
  if (withMusic) {
    const total = formatSec(timeline.totalSec)
    const fadeOutStart = formatSec(Math.max(timeline.totalSec - MUSIC_FADE_OUT_SEC, 0))
    filters.push(
      [
        musicPath
          ? `[${sceneCount * 2}:a]${AUDIO_FORMAT},atrim=end=${total}`
          : ambientPad(timeline.totalSec),
        `volume=${musicVolume}`,
        `afade=t=in:d=${MUSIC_FADE_IN_SEC}`,
        `afade=t=out:st=${fadeOutStart}:d=${MUSIC_FADE_OUT_SEC}[music]`,
      ].join(','),
    )
    filters.push(`[${audio}][music]amix=inputs=2:duration=first:normalize=0[aout]`)
    audio = 'aout'
  }

  return [
    '-y',
    '-nostdin',
    '-loglevel',
    'error',
    '-nostats',
    '-progress',
    'pipe:1',
    ...scenes.flatMap((scene) => ['-i', scene.imagePath]),
    ...scenes.flatMap((scene) => ['-i', scene.audioPath]),
    ...(withMusic && musicPath ? ['-stream_loop', '-1', '-i', musicPath] : []),
    '-filter_complex',
    filters.join(';'),
    '-map',
    '[vout]',
    '-map',
    `[${audio}]`,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '21',
    '-c:a',
    'aac',
    '-b:a',
    '160k',
    '-t',
    formatSec(timeline.totalSec),
    '-movflags',
    '+faststart',
    outputPath,
  ]
}
