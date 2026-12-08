const PREFIX = '[worker]'

/** Console logger; the prefix keeps worker output apart from the web app when both run together. */
export const log = {
  info: (...args: unknown[]) => console.log(PREFIX, ...args),
  warn: (...args: unknown[]) => console.warn(PREFIX, ...args),
  error: (...args: unknown[]) => console.error(PREFIX, ...args),
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
