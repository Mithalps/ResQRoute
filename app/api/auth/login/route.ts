import { NextResponse } from 'next/server'
import { apiError, callBackend, cookieOptions, readJson, rejectCrossSite, toNextResponse } from '@/lib/dispatch/backend'
import {
  BACKEND_ENDPOINTS,
  SESSION_COOKIE,
  parseLoginRequest,
  type LoginResponse,
  type SessionResponse,
} from '@/lib/dispatch/contracts'

export const dynamic = 'force-dynamic'

const MAX_SESSION_SECONDS = 12 * 60 * 60

export async function POST(request: Request) {
  const blocked = rejectCrossSite(request)
  if (blocked) return blocked

  const body = await readJson(request)
  if (!body.ok) return body.response

  const credentials = parseLoginRequest(body.value)
  if (!credentials) return apiError(400, { code: 'invalid_command', message: 'Enter an email address and password.' })

  const result = await callBackend(BACKEND_ENDPOINTS.login, { method: 'POST', body: credentials, credential: 'none' })
  if (result.kind === 'error' || result.status !== 200) return toNextResponse(result)

  const login = result.body as LoginResponse
  if (!login?.accessToken || !login.user) {
    return apiError(502, { code: 'backend_unavailable', message: 'The backend returned an unexpected login response.' })
  }

  const response = NextResponse.json<SessionResponse>({ user: login.user }, { headers: { 'Cache-Control': 'no-store' } })
  const maxAge = Math.min(MAX_SESSION_SECONDS, Math.max(60, Math.floor(login.expiresIn)))
  response.cookies.set(SESSION_COOKIE, login.accessToken, cookieOptions(maxAge))
  return response
}
