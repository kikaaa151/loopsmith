const REQUEST_TIMEOUT_MS = 60_000
const MAX_DETAIL_LENGTH = 200

export interface ApiRequest {
  /** Service name used in error messages, e.g. `Pexels`. */
  service: string
  url: string | URL
  init?: RequestInit
  /** Credential sent with the request; it is removed from every error message. */
  secret?: string
}

/**
 * `fetch` with a timeout for calls to external APIs. Every failure (network, timeout, non-2xx
 * status, unreadable body) surfaces as one error that names the service.
 */
export async function callApi<T>(
  { service, url, init, secret }: ApiRequest,
  read: (response: Response) => Promise<T>,
): Promise<T> {
  const scrub = (text: string): string => (secret ? text.replaceAll(secret, '***') : text)
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
    if (!response.ok) {
      // Scrubbed before anything else: tidying or shortening the text first could leave a
      // part of the secret behind that no longer matches it.
      const detail = scrub(await response.text().catch(() => ''))
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, MAX_DETAIL_LENGTH)
      throw new Error(`HTTP ${response.status}${detail ? `: ${detail}` : ''}`)
    }
    return await read(response)
  } catch (error) {
    // No `cause` on purpose: the original error can quote the request headers (Node does so
    // for an invalid header value), which would carry the secret into the logs.
    // eslint-disable-next-line preserve-caught-error
    throw new Error(`${service} request failed: ${scrub(describeFailure(error))}`)
  }
}

function describeFailure(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  if (error.name === 'TimeoutError') return `no response within ${REQUEST_TIMEOUT_MS / 1000} s`
  // Node reports network problems as a bare "fetch failed" and keeps the reason in `cause`.
  return error.cause instanceof Error ? `${error.message} (${error.cause.message})` : error.message
}
