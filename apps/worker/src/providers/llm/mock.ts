import {
  scriptSchema,
  type CreateJobInput,
  type Language,
  type LlmProvider,
  type Script,
  type VideoStyle,
} from '@loopsmith/shared'

interface DemoTexts {
  title: (topic: string) => string
  hook: (topic: string, style: string) => string
  /** Style names in the form that fits the hook sentence. */
  styles: Record<VideoStyle, string>
  points: [string, string, string, string]
  cta: string
}

/** Languages without their own texts get the English ones. */
const TEXTS: { en: DemoTexts } & Partial<Record<Language, DemoTexts>> = {
  en: {
    title: (topic) => `Demo: ${topic}`,
    hook: (topic, style) => `This is a LoopSmith demo of your ${style} video about “${topic}”.`,
    styles: {
      educational: 'educational',
      storytelling: 'storytelling',
      motivational: 'motivational',
      humorous: 'humorous',
      news: 'news',
    },
    points: [
      'No language model is connected yet, so this script is a built-in placeholder.',
      'Once a model is connected, AI writes the hook, the key points and the call to action for your topic.',
      'Every sentence then gets a voice-over and a matching picture.',
      'Finally, everything is rendered into a vertical video with subtitles and music.',
    ],
    cta: 'Connect a language model and let LoopSmith write the real script.',
  },
  cs: {
    title: (topic) => `Ukázka: ${topic}`,
    hook: (topic, style) => `Tohle je ukázka LoopSmith: vaše ${style} video na téma „${topic}“.`,
    styles: {
      educational: 'vzdělávací',
      storytelling: 'příběhové',
      motivational: 'motivační',
      humorous: 'humorné',
      news: 'zpravodajské',
    },
    points: [
      'Jazykový model zatím není připojený, proto je tento scénář jen vestavěná ukázka.',
      'Po připojení modelu napíše umělá inteligence úvod, hlavní body i výzvu k akci přímo na vaše téma.',
      'Každá věta pak dostane hlasový komentář a odpovídající obrázek.',
      'Nakonec se vše spojí do svislého videa s titulky a hudbou.',
    ],
    cta: 'Připojte jazykový model a nechte LoopSmith napsat skutečný scénář.',
  },
  sk: {
    title: (topic) => `Ukážka: ${topic}`,
    hook: (topic, style) => `Toto je ukážka LoopSmith: vaše ${style} video na tému „${topic}“.`,
    styles: {
      educational: 'vzdelávacie',
      storytelling: 'príbehové',
      motivational: 'motivačné',
      humorous: 'humorné',
      news: 'spravodajské',
    },
    points: [
      'Jazykový model zatiaľ nie je pripojený, preto je tento scenár len vstavaná ukážka.',
      'Po pripojení modelu napíše umelá inteligencia úvod, hlavné body aj výzvu na akciu priamo na vašu tému.',
      'Každá veta potom dostane hlasový komentár a zodpovedajúci obrázok.',
      'Nakoniec sa všetko spojí do zvislého videa s titulkami a hudbou.',
    ],
    cta: 'Pripojte jazykový model a nechajte LoopSmith napísať skutočný scenár.',
  },
}

/** English stock-photo searches matching the mood of each style. */
const KEYWORDS: Record<VideoStyle, string[]> = {
  educational: ['open book', 'science laboratory', 'night sky', 'library'],
  storytelling: ['campfire', 'old map', 'forest path', 'vintage typewriter'],
  motivational: ['mountain summit', 'sunrise run', 'open road', 'ocean waves'],
  humorous: ['funny dog', 'colorful balloons', 'confetti', 'playful cat'],
  news: ['city skyline', 'newspaper', 'world map', 'microphone'],
}

const MAX_TITLE_TOPIC_LENGTH = 100
const MAX_SPOKEN_TOPIC_LENGTH = 80

/** Keeps the placeholder short (and inside the schema limits) even for a 200-character topic. */
function shorten(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return clean
  // Dropping a trailing lone surrogate avoids cutting an emoji in half.
  const cut = clean.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '')
  return `${cut.trimEnd()}…`
}

function demoScript({ topic, style, language }: CreateJobInput): Script {
  const texts = TEXTS[language] ?? TEXTS.en
  return scriptSchema.parse({
    title: texts.title(shorten(topic, MAX_TITLE_TOPIC_LENGTH)),
    hook: texts.hook(shorten(topic, MAX_SPOKEN_TOPIC_LENGTH), texts.styles[style]),
    points: texts.points,
    cta: texts.cta,
    keywords: KEYWORDS[style],
  })
}

/** Key-less stand-in for an LLM: a deterministic script that openly says it is a demo. */
export function createMockLlm(): LlmProvider {
  return {
    name: 'mock',
    generateScript: async (input) => demoScript(input),
  }
}
