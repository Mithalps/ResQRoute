import { NextResponse } from 'next/server'
import { apiError, callBackend, cookieOptions, readJson, rejectCrossSite, toNextResponse } from '@/lib/dispatch/backend'
import {
  BACKEND_ENDPOINTS,
  TRACKING_COOKIE,
  parseReportRequest,
  type BackendReportResponse,
  type ReportResponse,
} from '@/lib/dispatch/contracts'

export const dynamic = 'force-dynamic'

const TRACKING_MAX_AGE = 24 * 60 * 60

/** Anonymous citizen report. The tracking token is kept in an HTTP-only cookie, never handed to page scripts. */
export async function POST(request: Request) {
  const blocked = rejectCrossSite(request)
  if (blocked) return blocked

  const body = await readJson(request)
  if (!body.ok) return body.response

  const report = parseReportRequest(body.value)
  if (!report) return apiError(400, { code: 'invalid_command', message: 'The report is incomplete or malformed.' })

  const result = await callBackend(BACKEND_ENDPOINTS.reports, { method: 'POST', body: report, credential: 'none' })
  if (result.kind === 'error' || result.status < 200 || result.status >= 300) return toNextResponse(result)

  const created = result.body as BackendReportResponse
  if (!created?.trackingToken || !created.incidentId) {
    return apiError(502, { code: 'backend_unavailable', message: 'The backend returned an unexpected report response.' })
  }

  const response = NextResponse.json<ReportResponse>(
    { incidentId: created.incidentId, serverTime: created.serverTime },
    { status: result.status, headers: { 'Cache-Control': 'no-store' } },
  )
  response.cookies.set(TRACKING_COOKIE, created.trackingToken, cookieOptions(TRACKING_MAX_AGE, '/api/dispatch'))
  return response
}
