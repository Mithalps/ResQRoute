import { apiError, callBackend, readJson, rejectCrossSite, toNextResponse } from '@/lib/dispatch/backend'
import { BACKEND_ENDPOINTS, parseWireCommand } from '@/lib/dispatch/contracts'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const blocked = rejectCrossSite(request)
  if (blocked) return blocked

  const body = await readJson(request)
  if (!body.ok) return body.response

  const command = parseWireCommand(body.value)
  if (!command) return apiError(400, { code: 'invalid_command', message: 'Unknown or malformed command.' })

  return toNextResponse(await callBackend(BACKEND_ENDPOINTS.commands, { method: 'POST', body: command, credential: 'session' }))
}
