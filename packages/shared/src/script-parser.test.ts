import { describe, expect, it } from 'vitest'

import { parseScript, ScriptParseError, scriptToSegments } from './script-parser'

const valid = {
  title: 'Black holes in 30 seconds',
  hook: 'A black hole is not a hole at all.',
  points: ['It is a huge mass in a tiny space.', 'Nothing escapes it.', 'Time slows down nearby.'],
  cta: 'Follow for more space facts.',
  keywords: ['black hole', 'galaxy'],
}

describe('parseScript', () => {
  it('parses strict JSON', () => {
    expect(parseScript(JSON.stringify(valid))).toEqual(valid)
  })

  it('extracts JSON from a fenced block surrounded by prose', () => {
    const raw = `Sure! Here is your script:\n\`\`\`json\n${JSON.stringify(valid, null, 2)}\n\`\`\`\nEnjoy!`
    expect(parseScript(raw)).toEqual(valid)
  })

  it('extracts a bare JSON object embedded in text', () => {
    expect(parseScript(`Here you go: ${JSON.stringify(valid)} Hope it helps.`)).toEqual(valid)
  })

  it('tolerates trailing commas', () => {
    const raw = '{"hook":"Hi there","points":["one","two","three",],"cta":"Bye now",}'
    expect(parseScript(raw).points).toEqual(['one', 'two', 'three'])
  })

  it('accepts alternative key names, wrapped objects and object points', () => {
    const raw = JSON.stringify({
      script: {
        Headline: 'Coffee',
        intro: 'Coffee is a fruit.',
        key_points: [{ text: 'First.' }, { point: 'Second.' }, { content: 'Third.' }],
        call_to_action: 'Share this.',
        image_queries: 'coffee beans, espresso',
      },
    })
    expect(parseScript(raw)).toEqual({
      title: 'Coffee',
      hook: 'Coffee is a fruit.',
      points: ['First.', 'Second.', 'Third.'],
      cta: 'Share this.',
      keywords: ['coffee beans', 'espresso'],
    })
  })

  it('strips list markers, markdown emphasis and wrapping quotes', () => {
    const raw = JSON.stringify({
      ...valid,
      hook: '"**Wait** for   it"',
      points: ['1. First point', '- Second point', '• Third point'],
    })
    const script = parseScript(raw)
    expect(script.hook).toBe('Wait for it')
    expect(script.points).toEqual(['First point', 'Second point', 'Third point'])
  })

  it('keeps at most five points', () => {
    const raw = JSON.stringify({ ...valid, points: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] })
    expect(parseScript(raw).points).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('rejects scripts with fewer than three points', () => {
    const raw = JSON.stringify({ ...valid, points: ['only', 'two'] })
    expect(() => parseScript(raw)).toThrow(ScriptParseError)
  })

  it('rejects scripts without a hook or a call to action', () => {
    expect(() => parseScript(JSON.stringify({ ...valid, hook: '' }))).toThrow(/hook/)
    expect(() => parseScript(JSON.stringify({ ...valid, cta: undefined }))).toThrow(/cta/)
  })

  it('falls back to the provided title, then to the hook', () => {
    const { title: _title, ...withoutTitle } = valid
    const raw = JSON.stringify(withoutTitle)
    expect(parseScript(raw, { fallbackTitle: 'My topic' }).title).toBe('My topic')
    expect(parseScript(raw).title).toBe(valid.hook)
  })

  it('defaults keywords to an empty list', () => {
    const { keywords: _keywords, ...withoutKeywords } = valid
    expect(parseScript(JSON.stringify(withoutKeywords)).keywords).toEqual([])
  })

  it('truncates over-long text instead of failing', () => {
    const script = parseScript(JSON.stringify({ ...valid, hook: 'word '.repeat(200) }))
    expect(script.hook.length).toBeLessThanOrEqual(300)
    expect(script.hook.endsWith('…')).toBe(true)
  })

  it('parses labelled plain text as a last resort', () => {
    const raw = [
      '**Title:** Sleep better',
      'Hook: You are sleeping wrong.',
      'Points:',
      '1. Keep the room cold.',
      '2. No screens before bed.',
      '* Same bedtime every day.',
      'CTA - Try it tonight.',
    ].join('\n')
    expect(parseScript(raw)).toEqual({
      title: 'Sleep better',
      hook: 'You are sleeping wrong.',
      points: ['Keep the room cold.', 'No screens before bed.', 'Same bedtime every day.'],
      cta: 'Try it tonight.',
      keywords: [],
    })
  })

  it('does not mistake ordinary sentences for labels', () => {
    const raw = ['Hook', 'Hooked on coffee? Read on.', '- a', '- b', '- c', 'CTA: Bye.'].join('\n')
    expect(parseScript(raw).hook).toBe('Hooked on coffee? Read on.')
  })

  it('throws a ScriptParseError carrying the raw response for garbage input', () => {
    const raw = 'I cannot help with that.'
    try {
      parseScript(raw)
      expect.unreachable('parseScript should have thrown')
    } catch (error) {
      expect(error).toBeInstanceOf(ScriptParseError)
      expect((error as ScriptParseError).raw).toBe(raw)
    }
  })

  it('keeps diacritics intact', () => {
    const raw = JSON.stringify({ ...valid, hook: 'Příliš žluťoučký kůň úpěl ďábelské ódy.' })
    expect(parseScript(raw).hook).toBe('Příliš žluťoučký kůň úpěl ďábelské ódy.')
  })
})

describe('scriptToSegments', () => {
  it('orders scenes as hook, points, call to action', () => {
    expect(scriptToSegments(valid)).toEqual([
      { id: 'hook', kind: 'hook', text: valid.hook },
      { id: 'point-1', kind: 'point', text: valid.points[0] },
      { id: 'point-2', kind: 'point', text: valid.points[1] },
      { id: 'point-3', kind: 'point', text: valid.points[2] },
      { id: 'cta', kind: 'cta', text: valid.cta },
    ])
  })
})
