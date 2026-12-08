import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'

import './globals.css'

export const metadata: Metadata = {
  title: 'LoopSmith - Turn a topic into a short video',
  description:
    'Pick a topic, a style and a language and LoopSmith renders a vertical 1080x1920 video for TikTok, Reels and Shorts.',
}

export const viewport: Viewport = {
  colorScheme: 'dark',
  themeColor: '#09090b',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="motion-safe:scroll-smooth">
      <body className="bg-zinc-950 text-zinc-100 antialiased">{children}</body>
    </html>
  )
}
