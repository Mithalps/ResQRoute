/**
 * Server-side initial data for the three consoles.
 *
 * Demo mode returns the synthetic snapshot exactly as before. HTTP mode loads the
 * caller's scoped state from the backend through the session cookie and reports
 * why it could not, instead of silently falling back to demo data.
 */
import { DISPATCH_MODE, type DispatchMode } from './config'
import { BACKEND_ENDPOINTS, type StateResponse } from './contracts'
import { callBackend } from './backend'
import { createDemoSnapshot } from './demo-data'
import type { DispatchSnapshot, ViewerRole } from './types'

export type ConsoleData =
  | { kind: 'ready'; mode: DispatchMode; snapshot: DispatchSnapshot }
  | { kind: 'unauthenticated' }
  | { kind: 'forbidden'; message: string }
  | { kind: 'unavailable'; message: string }

const CONSOLE_ROLES: Record<'dispatcher' | 'hospital', ViewerRole[]> = {
  dispatcher: ['dispatcher', 'supervisor'],
  hospital: ['hospital_staff'],
}

export async function loadConsoleData(console: 'dispatcher' | 'hospital'): Promise<ConsoleData> {
  if (DISPATCH_MODE === 'demo') return { kind: 'ready', mode: 'demo', snapshot: createDemoSnapshot() }

  const result = await callBackend(BACKEND_ENDPOINTS.state, { credential: 'session' })
  if (result.kind === 'error') {
    return result.status === 401 ? { kind: 'unauthenticated' } : { kind: 'unavailable', message: result.error.message }
  }
  if (result.status === 401) return { kind: 'unauthenticated' }
  if (result.status === 403) return { kind: 'forbidden', message: 'Your account cannot open this console.' }
  if (result.status !== 200) return { kind: 'unavailable', message: `The backend answered with status ${result.status}.` }

  const { snapshot } = result.body as StateResponse
  const role = snapshot.viewer?.role
  if (!role || !CONSOLE_ROLES[console].includes(role)) {
    return { kind: 'forbidden', message: 'Your account cannot open this console.' }
  }
  if (console === 'hospital' && !snapshot.viewer?.hospitalId) {
    return { kind: 'forbidden', message: 'Your account is not linked to a hospital.' }
  }
  return { kind: 'ready', mode: 'http', snapshot }
}

/**
 * Citizens are anonymous, so there is nothing to load up front in HTTP mode: the
 * tracking view fetches its own scoped incident after a report is submitted.
 */
export function citizenBootstrap(): DispatchSnapshot {
  if (DISPATCH_MODE === 'demo') return createDemoSnapshot()
  const demo = createDemoSnapshot()
  return { generatedAt: Date.now(), dispatcher: demo.dispatcher, incidents: [], hospitals: [], ambulances: [] }
}
