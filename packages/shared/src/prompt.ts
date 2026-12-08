import { LANGUAGE_NAMES } from './constants'
import type { CreateJobInput } from './schemas'

const STYLE_GUIDES: Record<CreateJobInput['style'], string> = {
  educational: 'Clear and factual. Teach one surprising, concrete thing per point.',
  storytelling: 'Tell a tiny story with a beginning, tension and a payoff.',
  motivational: 'Energetic and encouraging. Speak directly to the viewer.',
  humorous: 'Light, witty and playful, but never offensive.',
  news: 'Neutral, concise and to the point, like a news brief.',
}

/** Chat messages asking an LLM for a script that `parseScript` can read. */
export function buildScriptMessages(input: CreateJobInput): { system: string; user: string } {
  const language = LANGUAGE_NAMES[input.language]
  const system = [
    'You write scripts for short vertical videos (TikTok, Instagram Reels, YouTube Shorts).',
    'Respond with a single JSON object and nothing else, using exactly this shape:',
    '{"title": string, "hook": string, "points": string[], "cta": string, "keywords": string[]}',
    'Rules:',
    '- "hook": one attention-grabbing sentence, at most 20 words.',
    '- "points": 3 to 5 items, each one or two short spoken sentences (at most 25 words).',
    '- "cta": one short call to action, at most 15 words.',
    '- "title": a short title, at most 8 words.',
    '- "keywords": 3 to 6 short ENGLISH phrases describing photos that fit the video.',
    `- Write title, hook, points and cta in ${language}. No emojis, hashtags or markdown.`,
  ].join('\n')
  const user = [
    `Topic: ${input.topic}`,
    `Style: ${input.style} - ${STYLE_GUIDES[input.style]}`,
    `Language: ${language}`,
  ].join('\n')
  return { system, user }
}
