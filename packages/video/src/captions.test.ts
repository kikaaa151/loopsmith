import { describe, expect, it } from 'vitest'
import { buildAss, buildCaptionCues } from './captions'
import type { CaptionCue } from './captions'
import { buildTimeline } from './timeline'

const POP_IN = String.raw`{\fad(60,0)\fscx85\fscy85\t(0,120,\fscx100\fscy100)}`

/** Cues of a single scene whose narration lasts `audioSec`. */
function cuesFor(text: string, audioSec = 4): CaptionCue[] {
  return buildCaptionCues([{ text, kind: 'point' }], buildTimeline([audioSec]))
}

const texts = (cues: CaptionCue[]): string[] => cues.map((cue) => cue.text)

/** The text field of every Dialogue line, i.e. everything after the ninth comma. */
function dialogueTexts(ass: string): string[] {
  return ass
    .split('\n')
    .filter((line) => line.startsWith('Dialogue:'))
    .map((line) => line.split(',').slice(9).join(','))
}

describe('buildCaptionCues', () => {
  it('splits text into chunks of at most 4 words and 24 characters', () => {
    expect(texts(cuesFor('Octopuses have three hearts and blue blood'))).toEqual([
      'Octopuses have three',
      'hearts and blue blood',
    ])
    expect(texts(cuesFor('a b c d e f g h i'))).toEqual(['a b c d', 'e f g h', 'i'])
  })

  it('never splits a word and keeps its punctuation', () => {
    expect(texts(cuesFor('Wow! Geschwindigkeitsbegrenzungen, really?'))).toEqual([
      'Wow!',
      'Geschwindigkeitsbegrenzungen,',
      'really?',
    ])
  })

  it('keeps free-standing punctuation with the words before it', () => {
    expect(texts(cuesFor('Tu savais ça ? Incroyable – non !'))).toEqual([
      'Tu savais ça ?',
      'Incroyable – non !',
    ])
  })

  it('treats any run of whitespace, including line breaks, as one space', () => {
    expect(texts(cuesFor('  one\n two\t\tthree  '))).toEqual(['one two three'])
    expect(cuesFor('   ')).toEqual([])
  })

  it('spreads the narration window over the chunks by character count', () => {
    // 19 and 4 characters share the 2.3 s that follow the 0.3 s lead-in.
    const cues = cuesFor('aaaa bbbb cccc dddd eeee', 2.3)

    expect(texts(cues)).toEqual(['aaaa bbbb cccc dddd', 'eeee'])
    expect(cues[0]!.startSec).toBeCloseTo(0.3, 9)
    expect(cues[0]!.endSec).toBeCloseTo(2.2, 9)
    expect(cues[1]!.startSec).toBe(cues[0]!.endSec)
    expect(cues[1]!.endSec).toBeCloseTo(2.6, 9)
  })

  it('keeps every cue on screen for at least 0.25 s', () => {
    const cues = cuesFor('aaaaaaaaaaaaaaaaaaaaaaaa b cccccccccccccccccccccccc', 2)
    const durations = cues.map((cue) => cue.endSec - cue.startSec)

    expect(texts(cues)).toEqual(['aaaaaaaaaaaaaaaaaaaaaaaa', 'b', 'cccccccccccccccccccccccc'])
    expect(durations[0]).toBeCloseTo(0.875, 9)
    expect(durations[1]).toBeCloseTo(0.25, 9)
    expect(durations[2]).toBeCloseTo(0.875, 9)
  })

  it('shares a window that is too short for the minimum evenly', () => {
    const cues = cuesFor('a b c d e f g h i j k l', 0.6)

    expect(cues).toHaveLength(3)
    for (const cue of cues) expect(cue.endSec - cue.startSec).toBeCloseTo(0.2, 9)
    expect(cues.at(-1)!.endSec).toBeCloseTo(0.9, 9)
  })

  it('never lets cues overlap or leave their scene', () => {
    const scenes = [
      { text: 'Did you know that octopuses have three hearts?', kind: 'hook' as const },
      { text: 'Two pump blood through the gills, one through the body.', kind: 'point' as const },
      { text: 'Follow for more!', kind: 'cta' as const },
    ]
    const timeline = buildTimeline([2.8, 3.4, 1.2])
    const cues = buildCaptionCues(scenes, timeline)

    cues.forEach((cue, index) => {
      expect(cue.endSec).toBeGreaterThan(cue.startSec)
      if (index > 0) expect(cue.startSec).toBeGreaterThanOrEqual(cues[index - 1]!.endSec)
    })
    for (const [index, scene] of scenes.entries()) {
      const own = cues.filter((cue) => cue.kind === scene.kind)
      const timing = timeline.scenes[index]!
      expect(own.map((cue) => cue.text).join(' ')).toBe(scene.text)
      expect(own[0]!.startSec).toBe(timing.narrationStartSec)
      expect(own.at(-1)!.endSec).toBe(timing.narrationEndSec)
    }
  })

  it('refuses a timeline built for other scenes', () => {
    expect(() => buildCaptionCues([{ text: 'a', kind: 'hook' }], buildTimeline([1, 2]))).toThrow(
      /timeline/i,
    )
  })
})

describe('buildAss', () => {
  const cue = (text: string, overrides: Partial<CaptionCue> = {}): CaptionCue => ({
    startSec: 1,
    endSec: 2,
    text,
    kind: 'point',
    ...overrides,
  })

  it('declares a 1080x1920 v4.00+ script', () => {
    const lines = buildAss([]).split('\n')

    expect(lines[0]).toBe('[Script Info]')
    expect(lines).toEqual(
      expect.arrayContaining([
        'ScriptType: v4.00+',
        'PlayResX: 1080',
        'PlayResY: 1920',
        'WrapStyle: 0',
        'ScaledBorderAndShadow: yes',
        '[V4+ Styles]',
        '[Events]',
      ]),
    )
  })

  it('defines a bold white style and a yellow one for hooks', () => {
    const ass = buildAss([], 'Noto Sans')
    const layout = '&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,6,2,2,80,80,480,1'

    expect(ass).toContain(`Style: Default,Noto Sans,88,&H00FFFFFF,&H00FFFFFF,${layout}\n`)
    expect(ass).toContain(`Style: Hook,Noto Sans,88,&H0000E1FF,&H0000E1FF,${layout}\n`)
    expect(buildAss([])).toContain('Style: Default,DejaVu Sans,88,')
  })

  it('keeps a font name from shifting the style fields', () => {
    expect(buildAss([], 'Evil, Font\nStyle: X')).toContain('Style: Default,Evil Font Style: X,88,')
  })

  it('writes one Dialogue per cue with H:MM:SS.cc times and the matching style', () => {
    const ass = buildAss([
      cue('first', { startSec: 0.3, endSec: 1.239, kind: 'hook' }),
      cue('second', { startSec: 59.996, endSec: 61.5 }),
      cue('third', { startSec: 3599.99, endSec: 3725.004, kind: 'cta' }),
    ])

    expect(ass.split('\n').filter((line) => line.startsWith('Dialogue:'))).toEqual([
      `Dialogue: 0,0:00:00.30,0:00:01.24,Hook,,0,0,0,,${POP_IN}first`,
      `Dialogue: 0,0:01:00.00,0:01:01.50,Default,,0,0,0,,${POP_IN}second`,
      `Dialogue: 0,0:59:59.99,1:02:05.00,Default,,0,0,0,,${POP_IN}third`,
    ])
  })

  it('neutralises override tags, escapes and line breaks in the text', () => {
    const hostile = String.raw`{\an8\fs200}top \N left` + '\r\nDialogue: 0,evil'
    const ass = buildAss([cue(hostile), cue('next')])

    expect(dialogueTexts(ass)).toEqual([
      `${POP_IN}(/an8/fs200)top /N left Dialogue: 0,evil`,
      `${POP_IN}next`,
    ])
  })

  it('keeps diacritics intact as UTF-8', () => {
    const ass = buildAss([cue('Příliš žluťoučký kůň')])

    expect(dialogueTexts(ass)).toEqual([`${POP_IN}Příliš žluťoučký kůň`])
    expect(Buffer.from(ass, 'utf8').includes(Buffer.from('žluťoučký', 'utf8'))).toBe(true)
  })

  it('shrinks a cue whose longest word would not fit between the margins', () => {
    const [fits, tooLong] = dialogueTexts(
      buildAss([cue('Eighteen-character'), cue('die Donaudampfschifffahrtsgesellschaft')]),
    )

    expect(fits).toBe(`${POP_IN}Eighteen-character`)
    expect(tooLong).toBe(`${POP_IN}{\\fs46}die Donaudampfschifffahrtsgesellschaft`)
  })
})
