import { VIDEO_FPS, VIDEO_HEIGHT, VIDEO_WIDTH } from '@loopsmith/shared'
import { loadConfig } from '@loopsmith/shared/server'

import { LogoMark } from '@/components/icons'
import { ProviderNotice } from '@/components/provider-notice'
import { Studio } from '@/components/studio'

// Rendered per request so the provider configuration is read at runtime, not at build time.
export const dynamic = 'force-dynamic'

export default function HomePage() {
  const config = loadConfig()

  return (
    <div className="relative mx-auto flex min-h-dvh w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-80 bg-radial-[60%_100%_at_50%_0%] from-violet-600/25 to-transparent"
      />

      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div>
          <p className="flex items-center gap-2.5 text-sm font-semibold tracking-wide text-zinc-300">
            <LogoMark className="size-7" />
            LoopSmith
          </p>
          <h1 className="mt-4 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            Turn a topic into a short video
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-pretty text-zinc-400 sm:text-base">
            LoopSmith writes the script, records the voice-over, collects the images and renders a
            vertical video for TikTok, Reels and Shorts.
          </p>
        </div>
        <p className="hidden rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-zinc-400 sm:block">
          {VIDEO_WIDTH} × {VIDEO_HEIGHT} · {VIDEO_FPS} fps · MP4
        </p>
      </header>

      <main>
        <Studio
          notice={
            <ProviderNotice
              providers={{
                llm: config.llm.provider,
                tts: config.tts.provider,
                images: config.images.provider,
              }}
              demoMode={config.demoMode}
              className="order-2 lg:order-none lg:col-span-2"
            />
          }
        />
      </main>
    </div>
  )
}
