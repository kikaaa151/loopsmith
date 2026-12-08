/**
 * Rough narration length for a text. Used when there is no real audio to measure
 * (silent demo mode), so captions still stay on screen long enough to be read.
 */
export function estimateSpeechSeconds(text: string, wordsPerMinute = 150): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length
  const seconds = (words / wordsPerMinute) * 60 + 0.3
  return Math.max(1.5, Math.round(seconds * 100) / 100)
}
