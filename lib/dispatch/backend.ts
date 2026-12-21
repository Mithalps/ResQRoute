/**
 * Server-only helpers shared by the BFF route handlers and HTTP-mode page loaders.
 * Never import from a client component: it reads HTTP-only cookies and the backend URL.
 */
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { BACKEND_TIMEOUT_MS, DISPATCH_MODE, backendBaseUrl } from './config'
import { CSRF_HEADER, SESSION_COOKIE, TRACKING_COOKIE, TRACKING_HEADER, type ApiError } from './contracts'

export const MAX_BODY_BYTES = 16 * 1024

type Credential = 'session' | 'tracking' | 'none'

export type BackendResult =
  | { kind: 'response'; status: number; body: unknown }
  | { kind: 'error'; status: number; error: ApiError }

export function apiError(status: number, error: ApiError) {
  return NextResponse.json(error, { status, headers: { 'Cache-Control': 'no-store' } })
}

/** Cookie attributes. The v0 preview runs in a cross-site iframe, which needs SameSite=None outside production. */
export function cookieOptions(maxAgeSeconds: number, path = '/') {
  const production = process.env.NODE_ENV === 'production'
  return {
    httpOnly: true,
    secure: true,
    sameSite: production ? ('lax' as const) : ('none' as const),
    path,
    maxAge: maxAgeSeconds,
  }
}

/** Calls the FastAPI service, attaching the caller's credential from its HTTP-only cookie. */
export async function callBackend(
  path: string,
  { method = 'GET', body, credential }: { method?: 'GET' | 'POST'; body?: unknown; credential: Credential },
): Promise<BackendResult> {
  if (DISPATCH_MODE !== 'http') {
    return { kind: 'error', status: 503, error: { code: 'http_mode_disabled', message: 'The app is running in demo mode.' } }
  }
  const base = backendBaseUrl()
  if (!base) {
    return { kind: 'error', status: 503, error: { code: 'backend_unavailable', message: 'RESQ_API_BASE_URL is not configured.' } }
  }

  const jar = await cookies()
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  if (credential === 'session') {
    const token = jar.get(SESSION_COOKIE)?.value
    if (!token) return { kind: 'error', status: 401, error: { code: 'unauthorized', message: 'Sign in to continue.' } }
    headers.Authorization = `Bearer ${token}`
  } else if (credential === 'tracking') {
    const token = jar.get(TRACKING_COOKIE)?.value
    if (!token) return { kind: 'error', status: 404, error: { code: 'not_found', message: 'No active report on this device.' } }
    headers[TRACKING_HEADER] = token
  }

  try {
    const response = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
    })
    const parsed = await response.json().catch(() => null)
    return { kind: 'response', status: response.status, body: parsed }
  } catch {
    return { kind: 'error', status: 502, error: { code: 'backend_unavailable', message: 'The ResQRoute backend could not be reached.' } }
  }
}

export function toNextResponse(result: BackendResult) {
  if (result.kind === 'error') return apiError(result.status, result.error)
  return NextResponse.json(result.body ?? {}, { status: result.status, headers: { 'Cache-Control': 'no-store' } })
}

/**
 * Rejects cross-site state changes. Requires the custom CSRF header (which a
 * cross-site form cannot set) and, when present, a same-origin Origin header.
 */
export function rejectCrossSite(request: Request) {
  if (request.headers.get(CSRF_HEADER) !== '1') {
    return apiError(403, { code: 'forbidden', message: 'Missing request header.' })
  }
  const origin = request.headers.get('origin')
  if (origin) {
    const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
    try {
      if (new URL(origin).host !== host) return apiError(403, { code: 'forbidden', message: 'Cross-origin request rejected.' })
    } catch {
      return apiError(403, { code: 'forbidden', message: 'Invalid origin.' })
    }
  }
  return null
}

/** Reads a JSON body with a hard size cap. */
export async function readJson(request: Request): Promise<{ ok: true; value: unknown } | { ok: false; response: NextResponse }> {
  const text = await request.text()
  if (text.length > MAX_BODY_BYTES) {
    return { ok: false, response: apiError(413, { code: 'invalid_command', message: 'Request body too large.' }) }
  }
  try {
    return { ok: true, value: JSON.parse(text) }
  } catch {
    return { ok: false, response: apiError(400, { code: 'invalid_command', message: 'Request body is not valid JSON.' }) }
  }
}
