export const VIDEO_WIDTH = 1080
export const VIDEO_HEIGHT = 1920
export const VIDEO_FPS = 30

/** Name of the BullMQ queue shared by the web app (producer) and the worker (consumer). */
export const QUEUE_NAME = 'loopsmith-video'

export const VIDEO_STYLES = [
  'educational',
  'storytelling',
  'motivational',
  'humorous',
  'news',
] as const
export type VideoStyle = (typeof VIDEO_STYLES)[number]

export const STYLE_LABELS: Record<VideoStyle, string> = {
  educational: 'Educational',
  storytelling: 'Storytelling',
  motivational: 'Motivational',
  humorous: 'Humorous',
  news: 'News',
}

export const LANGUAGES = ['cs', 'en', 'sk', 'de', 'es', 'fr', 'pl'] as const
export type Language = (typeof LANGUAGES)[number]

export const LANGUAGE_NAMES: Record<Language, string> = {
  cs: 'Čeština',
  en: 'English',
  sk: 'Slovenčina',
  de: 'Deutsch',
  es: 'Español',
  fr: 'Français',
  pl: 'Polski',
}

export const JOB_STATUSES = ['queued', 'processing', 'completed', 'failed'] as const
export type JobStatus = (typeof JOB_STATUSES)[number]

/** Pipeline stages in execution order; `queued` and `done` bracket the real work. */
export const JOB_STAGES = ['queued', 'script', 'audio', 'images', 'render', 'done'] as const
export type JobStage = (typeof JOB_STAGES)[number]

export const STAGE_LABELS: Record<JobStage, string> = {
  queued: 'Waiting in queue',
  script: 'Writing the script',
  audio: 'Generating voice-over',
  images: 'Collecting images',
  render: 'Rendering video',
  done: 'Done',
}
