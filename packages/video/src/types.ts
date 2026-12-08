export interface RenderScene {
  /** Absolute path of a still image (png/jpg, any size); it is cover-fitted to 9:16. */
  imagePath: string
  /** Absolute path of this scene's narration (wav/mp3). */
  audioPath: string
  /** Measured narration length. */
  audioDurationSec: number
  /** Narration text, burned in as captions. */
  text: string
  kind: 'hook' | 'point' | 'cta'
}

export interface RenderOptions {
  /** At least one scene. */
  scenes: RenderScene[]
  /** Existing scratch directory; ffmpeg runs with it as the working directory. */
  workDir: string
  /** Absolute path of the mp4 to create (the parent directory must exist). */
  outputPath: string
  /** Optional background track; without it a soft ambient pad is synthesised. */
  musicPath?: string
  /** 0..1, default 0.12; 0 = no music at all. */
  musicVolume?: number
  /** Default 'DejaVu Sans'. */
  subtitleFont?: string
  /** Default 'ffmpeg'. */
  ffmpegPath?: string
  /** Called with a monotonically increasing ratio in 0..1. */
  onProgress?: (ratio: number) => void
  /** Aborting kills ffmpeg and rejects with the signal's reason. */
  signal?: AbortSignal
}

export interface RenderResult {
  outputPath: string
  durationSec: number
}
