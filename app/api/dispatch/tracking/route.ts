import { callBackend, toNextResponse } from '@/lib/dispatch/backend'
import { BACKEND_ENDPOINTS } from '@/lib/dispatch/contracts'

export const dynamic = 'force-dynamic'

/** Citizen's own report only, scoped by the HTTP-only tracking cookie. */
export async function GET() {
  return toNextResponse(await callBackend(BACKEND_ENDPOINTS.tracking, { credential: 'tracking' }))
}
