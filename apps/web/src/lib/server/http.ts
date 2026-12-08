import type { ApiErrorBody, ApiIssue } from '@/lib/api-error'

import { DatabaseUnavailableError } from './jobs'

/** JSON response that is never cached: job state changes from one request to the next. */
export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

export function errorResponse(status: number, error: string, issues?: ApiIssue[]): Response {
  const body: ApiErrorBody = issues ? { error, issues } : { error }
  return json(body, status)
}

/** One-line description of a thrown value. */
export function errorMessage(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  // Node reports a refused connection as an AggregateError with an empty message and a code.
  const code = 'code' in error && typeof error.code === 'string' ? error.code : error.name
  // Prisma spreads its messages over several lines.
  return (error.message || code).replace(/\s+/g, ' ').trim()
}

/** Turns anything a route handler did not expect into a JSON response instead of a crash. */
export function failureResponse(error: unknown): Response {
  if (error instanceof DatabaseUnavailableError) {
    console.error('[api] Database unavailable:', errorMessage(error.cause))
    return errorResponse(503, 'Database unavailable')
  }
  console.error('[api] Unexpected error:', error)
  return errorResponse(500, 'Internal server error')
}
