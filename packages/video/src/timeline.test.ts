import { describe, expect, it } from 'vitest'
import { FPS } from './constants'
import { buildTimeline } from './timeline'

describe('buildTimeline', () => {
  // Slots: 0.3 lead-in + 1.35 + 0.35 gap = 2 s, 2.15 + 0.35 gap = 2.5 s,
  // 1.05 + 0.35 gap + 0.6 tail = 2 s.
  const timeline = buildTimeline([1.35, 2.15, 1.05])

  it('lays the scenes out back to back', () => {
    expect(timeline.scenes.map((scene) => scene.slotSec)).toEqual([2, 2.5, 2])
    expect(timeline.scenes.map((scene) => scene.startSec)).toEqual([0, 2, 4.5])
    expect(timeline.totalSec).toBe(6.5)
  })

  it('extends every clip but the last one by the crossfade', () => {
    expect(timeline.scenes.map((scene) => scene.clipSec)).toEqual([2.4, 2.9, 2])

    // An xfade chain ends where its last input ends: at that input's offset plus its length.
    const last = timeline.scenes.at(-1)!
    expect(last.startSec + last.clipSec).toBe(timeline.totalSec)
  })

  it('delays only the first narration by the lead-in', () => {
    expect(timeline.scenes.map((scene) => scene.narrationStartSec)).toEqual([0.3, 2, 4.5])
    const ends = timeline.scenes.map((scene) => scene.narrationEndSec)
    expect(ends[0]).toBeCloseTo(1.65, 9)
    expect(ends[1]).toBeCloseTo(4.15, 9)
    expect(ends[2]).toBeCloseTo(5.55, 9)
  })

  it('gives a single scene the lead-in, the tail and no crossfade', () => {
    const single = buildTimeline([2.35])
    expect(single.scenes).toHaveLength(1)
    expect(single.scenes[0]).toMatchObject({ startSec: 0, slotSec: 3.6, clipSec: 3.6 })
    expect(single.totalSec).toBe(3.6)
  })

  it('snaps arbitrary durations to whole frames without cutting into the narration', () => {
    const durations = [1.234, 2.345, 0.987]
    const snapped = buildTimeline(durations)

    for (const [index, scene] of snapped.scenes.entries()) {
      for (const seconds of [scene.startSec, scene.slotSec, scene.clipSec]) {
        expect(seconds * FPS).toBeCloseTo(Math.round(seconds * FPS), 9)
      }
      const narrationSec = scene.narrationEndSec - scene.narrationStartSec
      expect(narrationSec).toBeCloseTo(durations[index]!, 9)
      expect(scene.narrationEndSec).toBeLessThan(scene.startSec + scene.slotSec)
    }
    expect(snapped.totalSec * FPS).toBeCloseTo(Math.round(snapped.totalSec * FPS), 9)
  })
})
