export function isTauri(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
  )
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  if (typeof error === 'string') return error
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>
    if (typeof record.message === 'string' && record.message) return record.message
    if (typeof record.error === 'string' && record.error) return record.error
    if (typeof record.details === 'string' && record.details) return record.details
    try {
      return JSON.stringify(record)
    } catch {
      return 'Unknown error object'
    }
  }
  if (error === undefined) return 'Unknown error (undefined rejection)'
  if (error === null) return 'Unknown error (null rejection)'
  return String(error)
}
