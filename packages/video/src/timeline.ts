import { FPS, GAP_SEC, LEAD_IN_SEC, TAIL_SEC, TRANSITION_SEC } from './constants'

export interface SceneTiming {
  /** Where the scene's slot starts on the output timeline; also the xfade offset into it. */
  startSec: number
  /** Narration plus its pauses. The narration audio of the scene is padded to exactly this. */
  slotSec: number
  /** Length of the scene's video clip: the slot plus the crossfade overlap with the next scene. */
  clipSec: number
  narrationStartSec: number
  narrationEndSec: number
}

export interface Timeline {
  scenes: SceneTiming[]
  totalSec: number
}

/**
 * Lays the scenes out back to back. Every duration is a whole number of frames, and a frame
 * is exactly 1470 samples of 44.1 kHz audio, so picture and sound end at the same instant.
 */
export function buildTimeline(audioDurationsSec: readonly number[]): Timeline {
  const transitionFrames = Math.round(TRANSITION_SEC * FPS)
  const lastIndex = audioDurationsSec.length - 1
  const scenes: SceneTiming[] = []
  let startFrame = 0

  audioDurationsSec.forEach((audioDurationSec, index) => {
    const leadInSec = index === 0 ? LEAD_IN_SEC : 0
    const tailSec = index === lastIndex ? TAIL_SEC : 0
    // Rounding moves the slot end by at most half a frame, which only touches the pause.
    const slotFrames = Math.round((leadInSec + audioDurationSec + GAP_SEC + tailSec) * FPS)
    const clipFrames = index === lastIndex ? slotFrames : slotFrames + transitionFrames
    const startSec = startFrame / FPS

    scenes.push({
      startSec,
      slotSec: slotFrames / FPS,
      clipSec: clipFrames / FPS,
      narrationStartSec: startSec + leadInSec,
      narrationEndSec: startSec + leadInSec + audioDurationSec,
    })
    startFrame += slotFrames
  })

  return { scenes, totalSec: startFrame / FPS }
}
