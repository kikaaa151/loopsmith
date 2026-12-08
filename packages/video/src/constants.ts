export const VIDEO_WIDTH = 1080
export const VIDEO_HEIGHT = 1920
export const FPS = 30

export const SAMPLE_RATE = 44100

/** Silence before the first narration. */
export const LEAD_IN_SEC = 0.3
/** Pause after every narration. */
export const GAP_SEC = 0.35
/** Crossfade between two scenes. */
export const TRANSITION_SEC = 0.4
/** Extra hold on the last scene so the video does not end abruptly. */
export const TAIL_SEC = 0.6

/** Written into `workDir`; ffmpeg runs there and refers to it by this bare name. */
export const CAPTIONS_FILE = 'captions.ass'

export const DEFAULT_MUSIC_VOLUME = 0.12
export const DEFAULT_SUBTITLE_FONT = 'DejaVu Sans'
export const DEFAULT_FFMPEG_PATH = 'ffmpeg'
export const DEFAULT_FFPROBE_PATH = 'ffprobe'
