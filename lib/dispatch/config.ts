/**
 * Data-source mode, fixed at build/dev-server start.
 *
 * - `demo` (default): synthetic data, accelerated simulation clock and simulation
 *   bots, shared between tabs of one browser through localStorage. No backend.
 * - `http`: every read and command goes through the Next.js BFF (`/api/...`) to the
 *   FastAPI backend. Server wall-clock time, no simulation bots, no local state.
 */
export type DispatchMode = 'demo' | 'http'

export const DISPATCH_MODE: DispatchMode = process.env.NEXT_PUBLIC_RESQ_MODE === 'http' ? 'http' : 'demo'

/** Server-only. Base URL of the FastAPI service, never exposed to the browser. */
export function backendBaseUrl(): string | null {
  const value = process.env.RESQ_API_BASE_URL?.trim()
  return value ? value.replace(/\/+$/, '') : null
}

export const BACKEND_TIMEOUT_MS = 8000

/** Polling interval for HTTP mode until SSE stream tickets land (Phase 2). */
export const HTTP_REFRESH_MS = 3000
