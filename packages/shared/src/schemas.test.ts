import { describe, expect, it } from 'vitest'

import { createJobInputSchema } from './schemas'

describe('createJobInputSchema', () => {
  it('trims the topic and applies the default style and language', () => {
    expect(createJobInputSchema.parse({ topic: '  Black holes  ' })).toEqual({
      topic: 'Black holes',
      style: 'educational',
      language: 'en',
    })
  })

  it('rejects topics that are too short or too long', () => {
    expect(createJobInputSchema.safeParse({ topic: ' a ' }).success).toBe(false)
    expect(createJobInputSchema.safeParse({ topic: 'a'.repeat(201) }).success).toBe(false)
    expect(createJobInputSchema.safeParse({ topic: 'a'.repeat(200) }).success).toBe(true)
  })

  it('rejects control characters, which PostgreSQL could not store', () => {
    for (const topic of ['null\u0000byte', 'two\nlines', 'tab\there', 'del\u007F']) {
      expect(createJobInputSchema.safeParse({ topic }).success).toBe(false)
    }
    expect(createJobInputSchema.safeParse({ topic: 'Příliš žluťoučký kůň 🐴' }).success).toBe(true)
  })

  it('rejects unknown styles and languages', () => {
    expect(createJobInputSchema.safeParse({ topic: 'Cats', style: 'epic' }).success).toBe(false)
    expect(createJobInputSchema.safeParse({ topic: 'Cats', language: 'xx' }).success).toBe(false)
  })
})
