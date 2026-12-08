import { LANGUAGES, scriptSchema, VIDEO_STYLES } from '@loopsmith/shared'
import { describe, expect, it } from 'vitest'

import { createMockLlm } from './mock'

describe('mock LLM', () => {
  const llm = createMockLlm()

  it.each(LANGUAGES)('writes a valid 4-point script in "%s" for every style', async (language) => {
    for (const style of VIDEO_STYLES) {
      for (const topic of ['Cats', 'x'.repeat(200)]) {
        const script = await llm.generateScript({ topic, style, language })
        expect(scriptSchema.parse(script)).toEqual(script)
        expect(script.points).toHaveLength(4)
        expect(script.keywords.length).toBeGreaterThanOrEqual(3)
        expect(script.keywords.join(' ')).toMatch(/^[a-z ]+$/)
      }
    }
  })

  it('is deterministic and built from the topic and the style', async () => {
    const input = { topic: 'How volcanoes work', style: 'educational', language: 'en' } as const
    const script = await llm.generateScript(input)

    expect(await llm.generateScript(input)).toEqual(script)
    expect(script.title).toBe('Demo: How volcanoes work')
    expect(script.hook).toContain('How volcanoes work')
    expect(script.hook).toContain('educational')

    const other = await llm.generateScript({ ...input, style: 'humorous' })
    expect(other.hook).not.toBe(script.hook)
    expect(other.keywords).not.toEqual(script.keywords)
  })

  it('localizes Czech and Slovak and falls back to English elsewhere', async () => {
    const hookIn = async (language: (typeof LANGUAGES)[number]) =>
      (await llm.generateScript({ topic: 'Sopky', style: 'news', language })).hook

    expect(await hookIn('cs')).toBe(
      'Tohle je ukázka LoopSmith: vaše zpravodajské video na téma „Sopky“.',
    )
    expect(await hookIn('sk')).toBe(
      'Toto je ukážka LoopSmith: vaše spravodajské video na tému „Sopky“.',
    )
    expect(await hookIn('de')).toBe(await hookIn('en'))
  })

  it('never cuts an emoji in half when shortening a long topic', async () => {
    const script = await llm.generateScript({
      topic: `${'a'.repeat(78)}🌋 and more`,
      style: 'news',
      language: 'en',
    })
    expect(script.hook).toContain(`${'a'.repeat(78)}…`)
    expect(script.hook).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
  })
})
