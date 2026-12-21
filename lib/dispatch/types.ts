export type Capability =
  | 'trauma_l1'
  | 'neurosurgery'
  | 'orthopaedics'
  | 'burns'
  | 'paediatric'
  | 'cardiac_cath'
  | 'ct_24h'
  | 'icu'

export const CAPABILITY_LABELS: Record<Capability, string> = {
  trauma_l1: 'Major trauma',
  neurosurgery: 'Neurosurgery',
  orthopaedics: 'Orthopaedics',
  burns: 'Burns unit',
  paediatric: 'Paediatric ED',
  cardiac_cath: 'Cardiac cath lab',
  ct_24h: 'CT 24/7',
  icu: 'ICU bed',
}

export type GeoPoint = { lat: number; lng: number }

/** Position on the schematic map placeholder, 0–100 on both axes. */
export type MapPoint = { x: number; y: number }

export type IncidentSeverity = 'critical' | 'serious' | 'stable'

export type IncidentStatus =
  | 'reported'
  | 'verified'
  | 'awaiting_acceptance'
  | 'destination_confirmed'
  | 'ambulance_assigned'
  | 'en_route_scene'
  | 'on_scene'
  | 'transporting'
  | 'arrived'
  | 'closed'

export type VerificationStatus = 'unverified' | 'verified' | 'disputed'

export type Verification = {
  status: VerificationStatus
  method: string
  notes: string
  checkedAt?: number
}

export type Injury = {
  area: string
  description: string
  severity: 'critical' | 'serious' | 'minor'
}

export type OfferStatus = 'pending' | 'accepted' | 'declined' | 'expired' | 'withdrawn'

export type HospitalOffer = {
  id: string
  hospitalId: string
  status: OfferStatus
  rank: number
  score: number
  sentAt: number
  expiresAt: number
  respondedAt?: number
  reason?: string
  automatic: boolean
}

export type AuditActor = 'system' | 'dispatcher' | 'hospital' | 'ambulance' | 'citizen'

export type AuditTone = 'emergency' | 'warning' | 'success' | 'info' | 'neutral'

export type AuditEvent = {
  id: string
  at: number
  actor: AuditActor
  actorName: string
  action: string
  detail?: string
  tone: AuditTone
}

export type Incident = {
  id: string
  title: string
  severity: IncidentSeverity
  status: IncidentStatus
  reportedAt: number
  source: string
  reporter: string
  address: string
  gps: GeoPoint
  position: MapPoint
  patients: number
  injuries: Injury[]
  details: string
  verification: Verification
  requiredCapabilities: Capability[]
  offers: HospitalOffer[]
  destinationHospitalId?: string
  ambulanceId?: string
  arrivalConfirmedAt?: number
  escalated: boolean
  audit: AuditEvent[]
  /** Idempotency key of the citizen report that created this incident, if any. */
  reportKey?: string
}

export type AccidentType = 'two_wheeler' | 'car_collision' | 'pedestrian' | 'heavy_vehicle' | 'single_vehicle' | 'other'

export type InjuryObservation =
  | 'not_responding'
  | 'breathing_difficulty'
  | 'heavy_bleeding'
  | 'trapped'
  | 'head_injury'
  | 'cannot_move'
  | 'burns'
  | 'child_involved'
  | 'walking_talking'

export type InjuredEstimate = '1' | '2' | '3-5' | '6+' | 'unknown'

/** What a member of the public submits. Severity and capabilities are derived by the engine. */
export type CitizenReport = {
  accidentType: AccidentType
  injured: InjuredEstimate
  observations: InjuryObservation[]
  address: string
  gps?: GeoPoint
  position: MapPoint
  locationMethod: 'device' | 'landmark' | 'manual'
  notes?: string
  contactName?: string
  contactPhone?: string
}

export type HospitalStatus = 'open' | 'limited' | 'diversion'

export type BedCount = { available: number; total: number }

export type Hospital = {
  id: string
  name: string
  shortName: string
  address: string
  gps: GeoPoint
  position: MapPoint
  capabilities: Capability[]
  status: HospitalStatus
  edBeds: BedCount
  icuBeds: BedCount
  traumaBayOpen: boolean
  /** Seconds a hospital has to respond to an offer before automatic fallback. */
  responseWindowSec: number
}

export type AmbulanceStatus =
  | 'available'
  | 'assigned'
  | 'en_route_scene'
  | 'on_scene'
  | 'transporting'
  | 'at_hospital'
  | 'out_of_service'

export type Ambulance = {
  id: string
  callSign: string
  level: 'ALS' | 'BLS'
  crew: string[]
  status: AmbulanceStatus
  position: MapPoint
  baseName: string
  incidentId?: string
}

export type DispatcherIdentity = {
  id: string
  name: string
  initials: string
  role: string
  console: string
  sector: string
}

export type ViewerRole = 'dispatcher' | 'hospital_staff' | 'supervisor'

/** Who the server says is signed in. Present only in HTTP mode; demo mode has no accounts. */
export type Viewer = {
  id: string
  displayName: string
  initials: string
  role: ViewerRole
  roleLabel: string
  /** Set for hospital staff. The server scopes every hospital read and command to it. */
  hospitalId?: string
}

export type DispatchSnapshot = {
  generatedAt: number
  dispatcher: DispatcherIdentity
  incidents: Incident[]
  hospitals: Hospital[]
  ambulances: Ambulance[]
  viewer?: Viewer
}

/**
 * Commands the consoles can issue. In demo mode they are applied locally by the
 * workflow reducer; in HTTP mode they are sent to the backend, which re-validates
 * them and derives actor identity and timestamps from the session.
 */
export type DispatchCommand =
  | { type: 'set_auto_fallback'; enabled: boolean }
  | { type: 'report_incident'; reportKey: string; report: CitizenReport }
  | { type: 'verify_incident'; incidentId: string }
  | { type: 'request_hospital'; incidentId: string; hospitalId?: string }
  | {
      type: 'hospital_response'
      incidentId: string
      offerId: string
      response: 'accepted' | 'declined'
      /** Responding hospital. Hospital consoles always send it so the offer can be checked against it. */
      hospitalId?: string
      reason?: string
      respondedBy?: string
    }
  | { type: 'confirm_arrival'; incidentId: string; hospitalId: string; respondedBy?: string }
  | { type: 'confirm_handover'; incidentId: string; hospitalId: string; respondedBy?: string }
  | { type: 'trigger_fallback'; incidentId: string }
  | { type: 'extend_offer'; incidentId: string; offerId: string; seconds: number }
  | { type: 'escalate'; incidentId: string }
  | { type: 'assign_ambulance'; incidentId: string; ambulanceId: string }
  | { type: 'advance_incident'; incidentId: string }
