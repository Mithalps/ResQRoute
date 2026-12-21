import { callBackend, toNextResponse } from '@/lib/dispatch/backend'
import { BACKEND_ENDPOINTS } from '@/lib/dispatch/contracts'

export const dynamic = 'force-dynamic'

export async function GET() {
  return toNextResponse(await callBackend(BACKEND_ENDPOINTS.state, { credential: 'session' }))
}
