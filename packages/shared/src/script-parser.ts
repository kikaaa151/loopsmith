import { scriptSchema, type Script } from './schemas'

/** Thrown when an LLM response cannot be turned into a valid script. */
export class ScriptParseError extends Error {
  readonly raw: string

  constructor(message: string, raw: string) {
    super(message)
    this.name = 'ScriptParseError'
    this.raw = raw
  }
}

export type SegmentKind = 'hook' | 'point' | 'cta'

/** One narrated scene of the video. */
export interface ScriptSegment {
  id: string
  kind: SegmentKind
  text: string
}

type Field = 'title' | 'hook' | 'points' | 'cta' | 'keywords'

// Models rarely stick to the requested key names, so accept the common variations.
// Keys are compared lower-cased with every non-letter removed (`call_to_action` -> `calltoaction`).
const FIELD_ALIASES: Record<Field, readonly string[]> = {
  title: ['title', 'headline', 'name'],
  hook: ['hook', 'intro', 'introduction', 'opening', 'opener'],
  points: [
    'points',
    'bullets',
    'bulletpoints',
    'keypoints',
    'mainpoints',
    'body',
    'items',
    'tips',
    'facts',
  ],
  cta: ['cta', 'calltoaction', 'outro', 'closing', 'ending'],
  keywords: ['keywords', 'imagequeries', 'imagekeywords', 'searchterms', 'visuals', 'tags'],
}

const MAX_LENGTH = { title: 120, hook: 300, point: 400, cta: 300, keyword: 60 } as const
const MAX_POINTS = 5
const MAX_KEYWORDS = 10

const BULLET = /^(?:\d+[.)]|[-*•–])\s+(.+)$/
const LABEL = /^(title|hook|points|key points|body|cta|call to action)\s*(?:[:\-–—]\s*(.*))?$/i

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z]/g, '')
}

function pickField(source: Record<string, unknown>, field: Field): unknown {
  const aliases = FIELD_ALIASES[field]
  for (const [key, value] of Object.entries(source)) {
    if (aliases.includes(normalizeKey(key))) return value
  }
  return undefined
}

function tryParseJson(text: string): Record<string, unknown> | undefined {
  // Second attempt tolerates trailing commas, a frequent LLM slip.
  for (const candidate of [text, text.replace(/,\s*([}\]])/g, '$1')]) {
    try {
      const value: unknown = JSON.parse(candidate)
      if (isRecord(value)) return value
    } catch {
      // try the next candidate
    }
  }
  return undefined
}

/** Some models wrap the script, e.g. `{"script": {...}}`. */
function unwrap(source: Record<string, unknown>): Record<string, unknown> {
  if (pickField(source, 'points') !== undefined || pickField(source, 'hook') !== undefined) {
    return source
  }
  for (const value of Object.values(source)) {
    if (isRecord(value) && pickField(value, 'points') !== undefined) return value
  }
  return source
}

function extractJsonObject(raw: string): Record<string, unknown> | undefined {
  const text = raw.replace(/^\uFEFF/, '').trim()
  const candidates: string[] = []
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)
  if (fenced?.[1]) candidates.push(fenced[1].trim())
  const first = text.indexOf('{')
  const last = text.lastIndexOf('}')
  if (first !== -1 && last > first) candidates.push(text.slice(first, last + 1))

  for (const candidate of candidates) {
    const parsed = tryParseJson(candidate)
    if (parsed) return unwrap(parsed)
  }
  return undefined
}

function labelToField(label: string): 'title' | 'hook' | 'points' | 'cta' {
  const key = normalizeKey(label)
  if (key === 'title' || key === 'hook') return key
  return key === 'cta' || key === 'calltoaction' ? 'cta' : 'points'
}

/** Fallback for models that ignore the JSON instruction and answer with labelled text. */
function parsePlainText(raw: string): Record<string, unknown> | undefined {
  const result: { title?: string; hook?: string; cta?: string; points: string[] } = { points: [] }
  let pending: 'title' | 'hook' | 'points' | 'cta' | undefined

  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (!trimmed) continue

    const bullet = BULLET.exec(trimmed)
    if (bullet?.[1]) {
      result.points.push(bullet[1])
      pending = undefined
      continue
    }

    const plain = trimmed.replace(/[*_#`]/g, '').trim()
    const label = LABEL.exec(plain)
    if (label?.[1]) {
      const field = labelToField(label[1])
      const rest = label[2]?.trim()
      if (rest && field !== 'points') {
        result[field] = rest
        pending = undefined
      } else {
        pending = field
      }
    } else if (pending === 'points') {
      result.points.push(plain)
    } else if (pending) {
      result[pending] = plain
      pending = undefined
    }
  }

  return result.hook || result.points.length > 0 ? result : undefined
}

function cleanText(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  return String(value)
    .replace(/\*\*|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:\d+[.)]|[-*•–])\s+/, '')
    .replace(/^["“„«](.*)["”“»]$/, '$1')
    .trim()
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  const lastSpace = cut.lastIndexOf(' ')
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`
}

function toStringList(value: unknown, separator: RegExp): string[] {
  if (typeof value === 'string') return value.split(separator)
  if (!Array.isArray(value)) return []
  return value.map((item: unknown) => {
    if (isRecord(item)) {
      const text =
        item.text ??
        item.point ??
        item.content ??
        item.description ??
        Object.values(item).find((entry) => typeof entry === 'string')
      return typeof text === 'string' ? text : ''
    }
    return typeof item === 'string' || typeof item === 'number' ? String(item) : ''
  })
}

/**
 * Turns a raw LLM response into a validated script.
 *
 * Accepts strict JSON, JSON wrapped in prose or code fences, alternative key names and,
 * as a last resort, labelled plain text ("Hook: ...", bullet list, "CTA: ...").
 * Extra points beyond five are dropped; fewer than three is an error.
 */
export function parseScript(raw: string, options: { fallbackTitle?: string } = {}): Script {
  const source = extractJsonObject(raw) ?? parsePlainText(raw)
  if (!source) throw new ScriptParseError('The response does not contain a script', raw)

  const hook = truncate(cleanText(pickField(source, 'hook')), MAX_LENGTH.hook)
  const cta = truncate(cleanText(pickField(source, 'cta')), MAX_LENGTH.cta)
  const points = toStringList(pickField(source, 'points'), /\r?\n/)
    .map(cleanText)
    .filter(Boolean)
    .slice(0, MAX_POINTS)
    .map((point) => truncate(point, MAX_LENGTH.point))
  const title = truncate(
    cleanText(pickField(source, 'title')) || cleanText(options.fallbackTitle) || hook,
    MAX_LENGTH.title,
  )
  const keywords = toStringList(pickField(source, 'keywords'), /[,\n]/)
    .map(cleanText)
    .filter(Boolean)
    .slice(0, MAX_KEYWORDS)
    .map((keyword) => truncate(keyword, MAX_LENGTH.keyword))

  const result = scriptSchema.safeParse({ title, hook, points, cta, keywords })
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.map(String).join('.') || 'script'}: ${issue.message}`)
      .join('; ')
    throw new ScriptParseError(`Invalid script (${problems})`, raw)
  }
  return result.data
}

/** Flattens a script into the ordered list of narrated scenes: hook, points, call to action. */
export function scriptToSegments(script: Script): ScriptSegment[] {
  return [
    { id: 'hook', kind: 'hook', text: script.hook },
    ...script.points.map((text, index): ScriptSegment => ({
      id: `point-${index + 1}`,
      kind: 'point',
      text,
    })),
    { id: 'cta', kind: 'cta', text: script.cta },
  ]
}
