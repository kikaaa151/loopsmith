import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'

import { loadConfig, videoFilePath } from '@loopsmith/shared/server'
import type { NextRequest } from 'next/server'

import { errorResponse, failureResponse, json } from '@/lib/server/http'
import { findJob } from '@/lib/server/jobs'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

interface ByteRange {
  start: number
  end: number
}

async function fileSize(filePath: string): Promise<number> {
  try {
    const stats = await stat(filePath)
    return stats.isFile() ? stats.size : 0
  } catch {
    return 0
  }
}

/**
 * Parses a `Range` header with a single byte range. Returns `undefined` when the whole file
 * should be sent (no header, or one this route does not understand, which HTTP allows a
 * server to ignore) and `'unsatisfiable'` when the range lies beyond the end of the file.
 */
function parseRange(header: string | null, size: number): ByteRange | 'unsatisfiable' | undefined {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '')
  const first = match?.[1] ?? ''
  const last = match?.[2] ?? ''
  if (!first && !last) return undefined

  if (!first) {
    // `bytes=-N`: the last N bytes.
    const length = Number(last)
    return length > 0 ? { start: Math.max(size - length, 0), end: size - 1 } : 'unsatisfiable'
  }
  const start = Number(first)
  if (last && Number(last) < start) return undefined
  if (start >= size) return 'unsatisfiable'
  return { start, end: last ? Math.min(Number(last), size - 1) : size - 1 }
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    const job = await findJob(id)
    if (job?.status !== 'completed') return errorResponse(404, 'Video not found')

    // The path is derived from the validated job id only, never from request input.
    const filePath = videoFilePath(loadConfig().storageDir, job.id)
    const size = await fileSize(filePath)
    if (size === 0) return errorResponse(404, 'Video not found')

    const range = parseRange(request.headers.get('range'), size)
    if (range === 'unsatisfiable') {
      const response = json({ error: 'Requested range not satisfiable' }, 416)
      response.headers.set('Content-Range', `bytes */${size}`)
      return response
    }

    const { start, end } = range ?? { start: 0, end: size - 1 }
    const headers = new Headers({
      'Content-Type': 'video/mp4',
      // The Next.js server drops this header and sends the body chunked; players still learn
      // the size from Content-Range.
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
      // A finished video never changes, and it should not be stored by shared caches.
      'Cache-Control': 'private, max-age=3600',
    })
    if (range) headers.set('Content-Range', `bytes ${start}-${end}/${size}`)
    if (request.nextUrl.searchParams.get('download') === '1') {
      headers.set('Content-Disposition', `attachment; filename="loopsmith-${job.id}.mp4"`)
    }

    // Next.js never reads the body of a HEAD request or of one that was aborted in the
    // meantime, and an unread file stream would keep its file handle open.
    const skipBody = request.method === 'HEAD' || request.signal.aborted
    const body = skipBody
      ? null
      : (Readable.toWeb(createReadStream(filePath, { start, end })) as ReadableStream<Uint8Array>)
    return new Response(body, { status: range ? 206 : 200, headers })
  } catch (error) {
    return failureResponse(error)
  }
}
