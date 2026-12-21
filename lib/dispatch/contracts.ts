/**
 * Typed REST contract between the browser, the Next.js BFF and the FastAPI backend.
 *
 * Browser ──(same-origin, HTTP-only cookies)──▶ BFF `/api/...` ──(Bearer JWT)──▶ FastAPI `/api/v1/...`
 *
 * The browser never sees the JWT or the backend URL. Actor identity, hospital scope
 * and all timestamps are derived by the backend from the session, never from the
 * request body; `toWireCommand` strips the client-side identity fields to make that
 * explicit.
 */
import type { CitizenReport, DispatchCommand, DispatchSnapshot, Viewer } from './types'
import type { ResponseRejection } from './workflow'

export const BACKEND_ENDPOINTS = {
  login: '/api/v1/auth/login',
  me: '/api/v1/auth/me',
  state: '/api/v1/dispatch/state',
  commands: '/api/v1/commands',
  reports: '/api/v1/reports',
  tracking: '/api/v1/reports/tracking',
} as const

export const BFF_ENDPOINTS = {
  login: '/api/auth/login',
  logout: '/api/auth/logout',
  session: '/api/auth/session',
  state: '/api/dispatch/state',
  commands: '/api/dispatch/commands',
  reports: '/api/dispatch/reports',
  tracking: '/api/dispatch/tracking',
} as const

export const SESSION_COOKIE = 'resq_session'
export const TRACKING_COOKIE = 'resq_tracking'
export const TRACKING_HEADER = 'X-Report-Tracking-Token'
/** Required on every state-changing BFF request. Cross-site forms cannot set it. */
export const CSRF_HEADER = 'X-ResQ-Request'

/* ---------- Auth ---------- */

export type LoginRequest = { email: string; password: string }
export type LoginResponse = { accessToken: string; expiresIn: number; user: Viewer }
export type SessionResponse = { user: Viewer }

/* ---------- Reads ---------- */

/**
 * GET state. The backend returns a view already scoped to the caller:
 * hospital staff only receive their own offers and inbound patients, and never
 * reporter contact details.
 */
export type StateResponse = {
  serverTime: number
  autoFallback: boolean
  snapshot: DispatchSnapshot
}

/* ---------- Citizen reports ---------- */

export type ReportRequest = { reportKey: string; report: CitizenReport }
/** Backend response. The BFF moves `trackingToken` into an HTTP-only cookie. */
export type BackendReportResponse = { incidentId: string; trackingToken: string; serverTime: number }
export type ReportResponse = { incidentId: string; serverTime: number }

/* ---------- Commands ---------- */

type StaffCommand = Exclude<DispatchCommand, { type: 'report_incident' }>
type WithoutActor<T> = T extends { type: 'hospital_response' | 'confirm_arrival' | 'confirm_handover' }
  ? Omit<T, 'hospitalId' | 'respondedBy'>
  : T

/** POST commands body. Hospital identity is never sent; the session decides it. */
export type WireCommand = WithoutActor<StaffCommand>

export const WIRE_COMMAND_TYPES = [
  'set_auto_fallback',
  'verify_incident',
  'request_hospital',
  'hospital_response',
  'confirm_arrival',
  'confirm_handover',
  'trigger_fallback',
  'extend_offer',
  'escalate',
  'assign_ambulance',
  'advance_incident',
] as const satisfies readonly WireCommand['type'][]

export type CommandRejectionCode =
  | ResponseRejection
  | 'rate_limited'
  | 'not_applicable'
  | 'not_found'
  | 'invalid_command'
  | 'unauthorized'
  | 'forbidden'
  | 'conflict'
  | 'backend_unavailable'
  | 'http_mode_disabled'

export type ApiError = { code: CommandRejectionCode; message: string }

export type CommandResult = { ok: true; serverTime: number } | ({ ok: false } & ApiError)

export function toWireCommand(command: StaffCommand): WireCommand {
  switch (command.type) {
    case 'hospital_response': {
      const { hospitalId: _hospitalId, respondedBy: _respondedBy, ...wire } = command
      return wire
    }
    case 'confirm_arrival':
    case 'confirm_handover': {
      const { hospitalId: _hospitalId, respondedBy: _respondedBy, ...wire } = command
      return wire
    }
    default:
      return command
  }
}

/* ---------- Shape validation (BFF). The backend remains the authority. ---------- */

const ID = /^[A-Za-z0-9_-]{1,64}$/
const isId = (value: unknown): value is string => typeof value === 'string' && ID.test(value)
const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function parseWireCommand(value: unknown): WireCommand | null {
  if (!isRecord(value) || typeof value.type !== 'string') return null
  const v = value
  switch (v.type) {
    case 'set_auto_fallback':
      return typeof v.enabled === 'boolean' ? { type: v.type, enabled: v.enabled } : null
    case 'verify_incident':
    case 'trigger_fallback':
    case 'escalate':
    case 'advance_incident':
    case 'confirm_arrival':
    case 'confirm_handover':
      return isId(v.incidentId) ? { type: v.type, incidentId: v.incidentId } : null
    case 'request_hospital':
      if (!isId(v.incidentId) || (v.hospitalId !== undefined && !isId(v.hospitalId))) return null
      return { type: v.type, incidentId: v.incidentId, hospitalId: v.hospitalId as string | undefined }
    case 'hospital_response':
      if (!isId(v.incidentId) || !isId(v.offerId)) return null
      if (v.response !== 'accepted' && v.response !== 'declined') return null
      if (v.reason !== undefined && !isText(v.reason, 200)) return null
      return { type: v.type, incidentId: v.incidentId, offerId: v.offerId, response: v.response, reason: v.reason as string | undefined }
    case 'extend_offer':
      if (!isId(v.incidentId) || !isId(v.offerId)) return null
      if (typeof v.seconds !== 'number' || !Number.isInteger(v.seconds) || v.seconds < 1 || v.seconds > 300) return null
      return { type: v.type, incidentId: v.incidentId, offerId: v.offerId, seconds: v.seconds }
    case 'assign_ambulance':
      return isId(v.incidentId) && isId(v.ambulanceId)
        ? { type: v.type, incidentId: v.incidentId, ambulanceId: v.ambulanceId }
        : null
    default:
      return null
  }
}

export function parseReportRequest(value: unknown): ReportRequest | null {
  if (!isRecord(value) || !isText(value.reportKey, 64) || !/^[A-Za-z0-9-]{8,64}$/.test(value.reportKey)) return null
  const r = value.report
  if (!isRecord(r)) return null
  if (typeof r.accidentType !== 'string' || typeof r.injured !== 'string') return null
  if (!Array.isArray(r.observations) || r.observations.length > 12 || !r.observations.every((o) => typeof o === 'string')) return null
  if (!isText(r.address, 200) || r.address.trim().length === 0) return null
  if (!isRecord(r.position) || typeof r.position.x !== 'number' || typeof r.position.y !== 'number') return null
  if (r.locationMethod !== 'device' && r.locationMethod !== 'landmark' && r.locationMethod !== 'manual') return null
  if (r.notes !== undefined && !isText(r.notes, 500)) return null
  if (r.contactName !== undefined && !isText(r.contactName, 80)) return null
  if (r.contactPhone !== undefined && !(isText(r.contactPhone, 20) && /^[+\d][\d\s-]{6,19}$/.test(r.contactPhone))) return null
  if (r.gps !== undefined && !(isRecord(r.gps) && typeof r.gps.lat === 'number' && typeof r.gps.lng === 'number')) return null
  return value as unknown as ReportRequest
}

export function parseLoginRequest(value: unknown): LoginRequest | null {
  if (!isRecord(value) || !isText(value.email, 254) || !isText(value.password, 256)) return null
  if (!value.email.includes('@') || value.password.length === 0) return null
  return { email: value.email, password: value.password }
}
