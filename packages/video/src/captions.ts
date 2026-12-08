import { DEFAULT_SUBTITLE_FONT, VIDEO_HEIGHT, VIDEO_WIDTH } from './constants'
import type { Timeline } from './timeline'
import type { RenderScene } from './types'

export interface CaptionCue {
  startSec: number
  endSec: number
  text: string
  kind: RenderScene['kind']
}

const MAX_CHUNK_WORDS = 4
const MAX_CHUNK_CHARS = 24
const MIN_CUE_SEC = 0.25

const FONT_SIZE = 88
/**
 * libass cannot break inside a word, so a longer one would run off both edges of the frame.
 * This many bold characters still fit between the side margins at full size.
 */
const MAX_FULL_SIZE_WORD_CHARS = 18
const OUTLINE = 6
const SHADOW = 2
const MARGIN_SIDE = 80
/** Lifts the captions above the caption/buttons overlay of TikTok, Reels and Shorts. */
const MARGIN_BOTTOM = 480

// ASS colours are &HAABBGGRR, with alpha 00 = opaque.
const WHITE = '&H00FFFFFF'
const YELLOW = '&H0000E1FF'
const BLACK = '&H00000000'
const SHADOW_COLOUR = '&H80000000'

const POP_IN = String.raw`{\fad(60,0)\fscx85\fscy85\t(0,120,\fscx100\fscy100)}`

const hasLetterOrDigit = (token: string): boolean => /[\p{L}\p{N}]/u.test(token)

function splitIntoChunks(text: string): string[] {
  const chunks: string[] = []
  let current = ''
  let words = 0

  for (const token of text.split(/\s+/).filter(Boolean)) {
    // A free-standing dash or a French " ?" stays with the words before it instead of
    // opening a cue of its own.
    const isWord = hasLetterOrDigit(token) || current === ''
    const isFull = words === MAX_CHUNK_WORDS || current.length + 1 + token.length > MAX_CHUNK_CHARS
    if (current !== '' && isWord && isFull) {
      chunks.push(current)
      current = ''
      words = 0
    }
    current = current === '' ? token : `${current} ${token}`
    if (isWord) words++
  }

  if (current !== '') chunks.push(current)
  return chunks
}

/**
 * Splits `totalSec` proportionally to `weights`, except that no share drops below MIN_CUE_SEC:
 * shares that would are pinned to the minimum and the rest is re-spread over the others.
 */
function spreadDuration(weights: readonly number[], totalSec: number): number[] {
  if (weights.length * MIN_CUE_SEC >= totalSec) {
    return weights.map(() => totalSec / weights.length)
  }

  let flexible = weights.map((_, index) => index)
  for (;;) {
    const weightSum = flexible.reduce((sum, index) => sum + weights[index]!, 0)
    const available = totalSec - (weights.length - flexible.length) * MIN_CUE_SEC
    const share = (index: number): number => (available * weights[index]!) / weightSum
    const stillFlexible = flexible.filter((index) => share(index) >= MIN_CUE_SEC)
    if (stillFlexible.length === flexible.length) {
      return weights.map((_, index) => (flexible.includes(index) ? share(index) : MIN_CUE_SEC))
    }
    flexible = stillFlexible
  }
}

/**
 * Turns every scene text into short cues that fill the scene's narration window. Cues of one
 * scene follow each other without gaps, so they can never overlap.
 */
export function buildCaptionCues(
  scenes: readonly Pick<RenderScene, 'text' | 'kind'>[],
  timeline: Timeline,
): CaptionCue[] {
  if (scenes.length !== timeline.scenes.length) {
    throw new Error('The timeline was built for a different number of scenes')
  }

  return timeline.scenes.flatMap((timing, sceneIndex) => {
    const { text, kind } = scenes[sceneIndex]!
    const chunks = splitIntoChunks(text)
    const durations = spreadDuration(
      chunks.map((chunk) => chunk.length),
      timing.narrationEndSec - timing.narrationStartSec,
    )

    let startSec = timing.narrationStartSec
    return chunks.map((chunk, chunkIndex) => {
      const isLast = chunkIndex === chunks.length - 1
      const endSec = isLast ? timing.narrationEndSec : startSec + durations[chunkIndex]!
      const cue: CaptionCue = { startSec, endSec, text: chunk, kind }
      startSec = endSec
      return cue
    })
  })
}

/** H:MM:SS.cc */
function formatAssTime(seconds: number): string {
  const centiseconds = Math.round(seconds * 100)
  const pad = (value: number): string => String(value).padStart(2, '0')
  const hours = Math.floor(centiseconds / 360_000)
  const minutes = Math.floor(centiseconds / 6000) % 60
  return `${hours}:${pad(minutes)}:${pad(Math.floor(centiseconds / 100) % 60)}.${pad(centiseconds % 100)}`
}

/**
 * Braces would open an override block and a backslash starts an escape such as \N, so
 * narration text could restyle or break the subtitles. Line breaks would end the event line.
 */
function escapeAssText(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replaceAll('{', '(')
    .replaceAll('}', ')')
    .replaceAll('\\', '/')
    .trim()
}

function styleLine(name: string, font: string, primaryColour: string): string {
  return [
    `Style: ${name}`,
    font,
    FONT_SIZE,
    primaryColour,
    primaryColour, // secondary colour: karaoke only, unused
    BLACK,
    SHADOW_COLOUR,
    -1, // bold
    0, // italic
    0, // underline
    0, // strike-out
    100, // scale x
    100, // scale y
    0, // spacing
    0, // angle
    1, // border style: outline + drop shadow
    OUTLINE,
    SHADOW,
    2, // alignment: bottom centre
    MARGIN_SIDE,
    MARGIN_SIDE,
    MARGIN_BOTTOM,
    1, // encoding: default
  ].join(',')
}

export function buildAss(cues: readonly CaptionCue[], font = DEFAULT_SUBTITLE_FONT): string {
  // A comma or a line break in the font name would shift the fields of the style line.
  const fontName = font.replace(/[\s,]+/g, ' ').trim()

  const lines = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${VIDEO_WIDTH}`,
    `PlayResY: ${VIDEO_HEIGHT}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    styleLine('Default', fontName, WHITE),
    styleLine('Hook', fontName, YELLOW),
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...cues.map((cue) => {
      const style = cue.kind === 'hook' ? 'Hook' : 'Default'
      const start = formatAssTime(cue.startSec)
      const end = formatAssTime(cue.endSec)
      const text = escapeAssText(cue.text)
      const longestWord = Math.max(...text.split(' ').map((word) => word.length))
      const shrink =
        longestWord > MAX_FULL_SIZE_WORD_CHARS
          ? `{\\fs${Math.floor((FONT_SIZE * MAX_FULL_SIZE_WORD_CHARS) / longestWord)}}`
          : ''
      return `Dialogue: 0,${start},${end},${style},,0,0,0,,${POP_IN}${shrink}${text}`
    }),
  ]
  return lines.join('\n') + '\n'
}
