import { describe, expect, it } from 'vitest'
import { buildRenderCommand } from './command'
import type { RenderCommandOptions } from './command'
import { buildTimeline } from './timeline'

const AUDIO_FORMAT = 'aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo'

const scenes = [
  { imagePath: '/job/scene 0, a.png', audioPath: '/job/scene-0.wav' },
  { imagePath: '/job/scene-1.jpg', audioPath: '/job/scene-1.mp3' },
  { imagePath: 'C:\\job\\scene-2.png', audioPath: 'C:\\job\\scene-2.wav' },
]
// Slots of 2, 2.5 and 2 seconds: scenes start at 0, 2 and 4.5 and the video lasts 6.5 s.
const timeline = buildTimeline([1.35, 2.15, 1.05])

function build(overrides: Partial<RenderCommandOptions> = {}): string[] {
  return buildRenderCommand({ scenes, timeline, outputPath: '/out/video.mp4', ...overrides })
}

/** The argument that follows every occurrence of `flag`. */
function valuesOf(args: string[], flag: string): string[] {
  return args.flatMap((arg, index) => (arg === flag ? [args[index + 1]!] : []))
}

function filtersOf(args: string[]): string[] {
  return valuesOf(args, '-filter_complex')[0]!.split(';')
}

describe('buildRenderCommand', () => {
  it('passes images, then narrations, as untouched input arguments', () => {
    const args = build()

    expect(valuesOf(args, '-i')).toEqual([
      '/job/scene 0, a.png',
      '/job/scene-1.jpg',
      'C:\\job\\scene-2.png',
      '/job/scene-0.wav',
      '/job/scene-1.mp3',
      'C:\\job\\scene-2.wav',
    ])
    expect(args).not.toContain('-stream_loop')
    expect(args.at(-1)).toBe('/out/video.mp4')
  })

  it('turns every still into a 9:16 Ken Burns clip of its exact length', () => {
    const filters = filtersOf(build())
    const zoomPan = (zoom: string, frames: number): string =>
      "crop=w='min(iw,ih*1080/1920)':h='min(ih,iw*1920/1080)'," +
      'scale=2160:3840:out_color_matrix=bt709:out_range=tv,' +
      `zoompan=z='${zoom}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'` +
      `:d=${frames}:s=1080x1920:fps=30,setsar=1,format=yuv444p`

    // Clips last 2.4, 2.9 and 2 seconds; the zoom direction alternates.
    expect(filters).toContain(`[0:v]${zoomPan('1+0.1*on/71', 72)}[v0]`)
    expect(filters).toContain(`[1:v]${zoomPan('1.1-0.1*on/86', 87)}[v1]`)
    expect(filters).toContain(`[2:v]${zoomPan('1+0.1*on/59', 60)}[v2]`)
  })

  it('chains crossfades at the scene starts and burns the captions in afterwards', () => {
    const filters = filtersOf(build())

    expect(filters).toContain('[v0][v1]xfade=transition=fade:duration=0.4:offset=2[x1]')
    expect(filters).toContain('[x1][v2]xfade=transition=slideleft:duration=0.4:offset=4.5[x2]')
    expect(filters).toContain('[x2]ass=captions.ass,format=yuv420p[vout]')
    expect(valuesOf(build(), '-map')[0]).toBe('[vout]')
  })

  it('cycles through four transitions', () => {
    const six = Array.from({ length: 6 }, () => scenes[0]!)
    const filters = filtersOf(build({ scenes: six, timeline: buildTimeline(six.map(() => 1.65)) }))
    const transitions = filters.flatMap(
      (filter) => /xfade=transition=(\w+)/.exec(filter)?.[1] ?? [],
    )

    expect(transitions).toEqual(['fade', 'slideleft', 'smoothup', 'circleopen', 'fade'])
    // The last scene starts after one 2.3 s slot (with the lead-in) and four 2 s slots.
    expect(filters).toContain('[x4][v5]xfade=transition=fade:duration=0.4:offset=10.3[x5]')
  })

  it('pads every narration to its slot and joins them', () => {
    const filters = filtersOf(build())

    expect(filters).toContain(
      `[3:a]${AUDIO_FORMAT},adelay=300:all=1,apad=whole_dur=2,atrim=end=2[a0]`,
    )
    expect(filters).toContain(`[4:a]${AUDIO_FORMAT},apad=whole_dur=2.5,atrim=end=2.5[a1]`)
    expect(filters).toContain(`[5:a]${AUDIO_FORMAT},apad=whole_dur=2,atrim=end=2[a2]`)
    expect(filters).toContain('[a0][a1][a2]concat=n=3:v=0:a=1[narration]')
  })

  it('synthesises an ambient pad when there is no music file', () => {
    const args = build()
    const pad = filtersOf(args).find((filter) => filter.startsWith('aevalsrc='))!

    expect(pad).toMatch(/^aevalsrc=exprs='[^']+\|[^']+':s=44100:d=6\.5,lowpass=f=\d+,/)
    expect(pad.match(/sin\(2\*PI\*[\d.]+\*t\)\*/g)).toHaveLength(8) // 4 partials x 2 channels
    expect(pad).toMatch(/,volume=0\.12,afade=t=in:d=0\.8,afade=t=out:st=5\.3:d=1\.2\[music\]$/)
    expect(filtersOf(args).at(-1)).toBe(
      '[narration][music]amix=inputs=2:duration=first:normalize=0[aout]',
    )
    expect(valuesOf(args, '-map')).toEqual(['[vout]', '[aout]'])
  })

  it('loops a given music file under the whole video', () => {
    const args = build({ musicPath: '/music/track.mp3', musicVolume: 0.3 })
    const filters = filtersOf(args)

    expect(args.slice(args.indexOf('-stream_loop'), args.indexOf('-filter_complex'))).toEqual([
      '-stream_loop',
      '-1',
      '-i',
      '/music/track.mp3',
    ])
    expect(valuesOf(args, '-i')).toHaveLength(7)
    expect(filters).toContain(
      `[6:a]${AUDIO_FORMAT},atrim=end=6.5,volume=0.3,afade=t=in:d=0.8,afade=t=out:st=5.3:d=1.2[music]`,
    )
    expect(filters.join(';')).not.toContain('aevalsrc')
    expect(valuesOf(args, '-map')).toEqual(['[vout]', '[aout]'])
  })

  it('leaves the music out entirely at volume 0', () => {
    const args = build({ musicPath: '/music/track.mp3', musicVolume: 0 })
    const graph = filtersOf(args).join(';')

    expect(valuesOf(args, '-i')).toHaveLength(6)
    expect(args).not.toContain('-stream_loop')
    expect(graph).not.toMatch(/aevalsrc|amix|\[music\]/)
    expect(valuesOf(args, '-map')).toEqual(['[vout]', '[narration]'])
  })

  it('needs neither xfade nor concat for a single scene', () => {
    const single = { scenes: scenes.slice(0, 1), timeline: buildTimeline([2.35]) }
    const withMusic = build(single)
    const withoutMusic = build({ ...single, musicVolume: 0 })

    expect(filtersOf(withMusic).join(';')).not.toMatch(/xfade|concat/)
    expect(filtersOf(withMusic)).toContain('[v0]ass=captions.ass,format=yuv420p[vout]')
    expect(filtersOf(withMusic)).toContain(
      `[1:a]${AUDIO_FORMAT},adelay=300:all=1,apad=whole_dur=3.6,atrim=end=3.6[a0]`,
    )
    expect(filtersOf(withMusic).at(-1)).toBe(
      '[a0][music]amix=inputs=2:duration=first:normalize=0[aout]',
    )
    expect(valuesOf(withoutMusic, '-map')).toEqual(['[vout]', '[a0]'])
    expect(valuesOf(withoutMusic, '-t')).toEqual(['3.6'])
  })

  it('encodes H.264 and AAC into a streamable MP4 and reports progress on stdout', () => {
    const args = build()
    const contains = (...sequence: string[]): boolean =>
      args.some((_, index) => sequence.every((value, offset) => args[index + offset] === value))

    expect(contains('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21')).toBe(true)
    expect(contains('-c:a', 'aac', '-b:a', '160k')).toBe(true)
    expect(contains('-t', '6.5')).toBe(true)
    expect(contains('-movflags', '+faststart')).toBe(true)
    expect(contains('-progress', 'pipe:1')).toBe(true)
    expect(contains('-loglevel', 'error')).toBe(true)
    expect(args).toEqual(expect.arrayContaining(['-y', '-nostats', '-nostdin']))
  })

  it('refuses a timeline that does not belong to the scenes', () => {
    expect(() => build({ timeline: buildTimeline([1, 2]) })).toThrow(/timeline/i)
    expect(() => build({ scenes: [], timeline: buildTimeline([]) })).toThrow(/timeline/i)
  })
})
