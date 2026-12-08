/** Payload of a BullMQ job; everything else lives in the database row. */
export interface VideoJobPayload {
  jobId: string
}

export interface RedisConnectionOptions {
  host: string
  port: number
  username?: string
  password?: string
  db?: number
  tls?: Record<string, never>
}

/**
 * Converts a `redis://` / `rediss://` URL into plain connection options.
 * Error messages never echo the URL because it may contain a password.
 */
export function redisConnectionFromUrl(url: string): RedisConnectionOptions {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new Error('REDIS_URL is not a valid URL')
  }
  if (parsed.protocol !== 'redis:' && parsed.protocol !== 'rediss:') {
    throw new Error('REDIS_URL must start with redis:// or rediss://')
  }

  const options: RedisConnectionOptions = {
    host: parsed.hostname.replace(/^\[|\]$/g, '') || 'localhost',
    port: parsed.port ? Number(parsed.port) : 6379,
  }
  if (parsed.username) options.username = decodeURIComponent(parsed.username)
  if (parsed.password) options.password = decodeURIComponent(parsed.password)

  const database = parsed.pathname.replace(/^\//, '')
  if (database) {
    const index = Number(database)
    if (!Number.isInteger(index) || index < 0) {
      throw new Error('REDIS_URL database must be a non-negative integer')
    }
    options.db = index
  }
  if (parsed.protocol === 'rediss:') options.tls = {}
  return options
}
