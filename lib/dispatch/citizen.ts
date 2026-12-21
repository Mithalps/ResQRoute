/**
 * Citizen-facing helpers. Nothing here changes workflow state: reports are applied by
 * the shared `dispatchReducer` and tracking is derived from the same incident record
 * the dispatcher and hospital consoles read.
 */
import { distance } from './matching'
import type {
  AccidentType,
  Ambulance,
  Capability,
  CitizenReport,
  GeoPoint,
  Hospital,
  Incident,
  IncidentSeverity,
  InjuredEstimate,
  Injury,
  InjuryObservation,
  MapPoint,
} from './types'

export const ACCIDENT_TYPES: { id: AccidentType; label: string }[] = [
  { id: 'two_wheeler', label: 'Two-wheeler' },
  { id: 'car_collision', label: 'Car collision' },
  { id: 'pedestrian', label: 'Pedestrian hit' },
  { id: 'heavy_vehicle', label: 'Bus or truck' },
  { id: 'single_vehicle', label: 'Single vehicle' },
  { id: 'other', label: 'Other / not sure' },
]

export const INJURED_OPTIONS: { id: InjuredEstimate; label: string }[] = [
  { id: '1', label: '1' },
  { id: '2', label: '2' },
  { id: '3-5', label: '3–5' },
  { id: '6+', label: '6+' },
  { id: 'unknown', label: 'Not sure' },
]

type ObservationRule = {
  id: InjuryObservation
  label: string
  severity: IncidentSeverity
  capabilities: Capability[]
  injury?: Omit<Injury, 'description'> & { description: string }
}

export const OBSERVATIONS: ObservationRule[] = [
  { id: 'not_responding', label: 'Not responding', severity: 'critical', capabilities: ['trauma_l1', 'ct_24h', 'icu'], injury: { area: 'Responsiveness', description: 'Person not responding (reported by bystander)', severity: 'critical' } },
  { id: 'breathing_difficulty', label: 'Trouble breathing', severity: 'critical', capabilities: ['trauma_l1', 'icu'], injury: { area: 'Breathing', description: 'Breathing difficulty observed', severity: 'critical' } },
  { id: 'heavy_bleeding', label: 'Heavy bleeding', severity: 'critical', capabilities: ['trauma_l1'], injury: { area: 'Bleeding', description: 'Heavy bleeding observed', severity: 'critical' } },
  { id: 'trapped', label: 'Someone trapped', severity: 'serious', capabilities: ['trauma_l1', 'orthopaedics'], injury: { area: 'Entrapment', description: 'Person trapped in vehicle', severity: 'serious' } },
  { id: 'head_injury', label: 'Visible head injury', severity: 'serious', capabilities: ['neurosurgery', 'ct_24h'], injury: { area: 'Head', description: 'Visible head injury', severity: 'serious' } },
  { id: 'cannot_move', label: "Can't move a limb", severity: 'serious', capabilities: ['orthopaedics'], injury: { area: 'Limb', description: 'Unable to move limb, possible fracture', severity: 'serious' } },
  { id: 'burns', label: 'Fire or burns', severity: 'serious', capabilities: ['burns'], injury: { area: 'Burns', description: 'Fire or burns at scene', severity: 'serious' } },
  { id: 'child_involved', label: 'Child involved', severity: 'stable', capabilities: ['paediatric'] },
  { id: 'walking_talking', label: 'Everyone walking and talking', severity: 'stable', capabilities: [], injury: { area: 'General', description: 'Injured people walking and talking', severity: 'minor' } },
]

const SEVERITY_RANK: Record<IncidentSeverity, number> = { stable: 0, serious: 1, critical: 2 }

export const PATIENTS_FOR_ESTIMATE: Record<InjuredEstimate, number> = { '1': 1, '2': 2, '3-5': 4, '6+': 6, unknown: 1 }

/**
 * Provisional, rule-based triage from what a bystander can see. It is not a diagnosis:
 * it only seeds severity and required capabilities so matching can start, and the
 * dispatcher reviews it during verification.
 */
export function provisionalTriage(report: CitizenReport) {
  const rules = OBSERVATIONS.filter((rule) => report.observations.includes(rule.id))
  let severity: IncidentSeverity = 'stable'
  for (const rule of rules) if (SEVERITY_RANK[rule.severity] > SEVERITY_RANK[severity]) severity = rule.severity

  const patients = PATIENTS_FOR_ESTIMATE[report.injured]
  const highEnergy = report.accidentType === 'pedestrian' || report.accidentType === 'heavy_vehicle'
  if (severity === 'stable' && !report.observations.includes('walking_talking') && (highEnergy || patients >= 3)) {
    severity = 'serious'
  }

  const capabilities = new Set<Capability>(['ct_24h'])
  if (severity === 'critical') capabilities.add('trauma_l1')
  if (severity !== 'stable' && capabilities.size === 1) capabilities.add('orthopaedics')
  for (const rule of rules) for (const capability of rule.capabilities) capabilities.add(capability)
  if (severity === 'stable') capabilities.delete('trauma_l1')

  const injuries: Injury[] = rules.flatMap((rule) => (rule.injury ? [rule.injury] : []))
  if (injuries.length === 0) {
    injuries.push({ area: 'Unknown', description: 'No observations given. Caller did not describe injuries.', severity: 'minor' })
  }

  return { severity, patients, requiredCapabilities: [...capabilities], injuries }
}

export function accidentLabel(type: AccidentType) {
  return ACCIDENT_TYPES.find((item) => item.id === type)?.label ?? 'Road accident'
}

/** Geographic bounds of the synthetic demo sector shown on the schematic map. */
const DEMO_BOUNDS = { north: 51.54, south: 51.48, west: -0.225, east: -0.07 }

export function isInDemoArea({ lat, lng }: GeoPoint) {
  return lat <= DEMO_BOUNDS.north && lat >= DEMO_BOUNDS.south && lng >= DEMO_BOUNDS.west && lng <= DEMO_BOUNDS.east
}

const clampPct = (value: number) => Math.min(94, Math.max(6, value))

export function gpsToMapPoint({ lat, lng }: GeoPoint): MapPoint {
  return {
    x: clampPct(((lng - DEMO_BOUNDS.west) / (DEMO_BOUNDS.east - DEMO_BOUNDS.west)) * 100),
    y: clampPct(((DEMO_BOUNDS.north - lat) / (DEMO_BOUNDS.north - DEMO_BOUNDS.south)) * 100),
  }
}

export function mapPointToGps({ x, y }: MapPoint): GeoPoint {
  return {
    lat: Number((DEMO_BOUNDS.north - (y / 100) * (DEMO_BOUNDS.north - DEMO_BOUNDS.south)).toFixed(5)),
    lng: Number((DEMO_BOUNDS.west + (x / 100) * (DEMO_BOUNDS.east - DEMO_BOUNDS.west)).toFixed(5)),
  }
}

/** Centre of the demo sector, used when a real device location falls outside it. */
export const DEMO_CENTRE: MapPoint = { x: 50, y: 48 }

export type Landmark = { id: string; label: string; position: MapPoint }

/** Fictional landmarks inside the demo sector for quick manual location entry. */
export const DEMO_LANDMARKS: Landmark[] = [
  { id: 'lm-ring4', label: 'Ring Road, Exit 6 northbound', position: { x: 34, y: 46 } },
  { id: 'lm-market', label: 'Market Square junction', position: { x: 55, y: 42 } },
  { id: 'lm-canal', label: 'Canal Street flyover', position: { x: 70, y: 28 } },
  { id: 'lm-station', label: 'Central Station forecourt', position: { x: 46, y: 60 } },
  { id: 'lm-harbour', label: 'Harbour Bridge east approach', position: { x: 82, y: 58 } },
  { id: 'lm-west', label: 'Westway service road', position: { x: 14, y: 34 } },
]

/** Deterministic approximate position for free-text addresses we cannot geocode in demo mode. */
export function approximatePosition(address: string): MapPoint {
  let hash = 0
  for (const char of address.trim().toLowerCase()) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return { x: 15 + (hash % 70), y: 15 + ((hash >>> 8) % 70) }
}

/** Active incident nearby reported recently, used to flag likely duplicates for the dispatcher. */
export function findPossibleDuplicate(incidents: Incident[], position: MapPoint, now: number) {
  return incidents.find(
    (incident) =>
      incident.status !== 'closed' && distance(incident.position, position) <= 4 && now - incident.reportedAt <= 15 * 60 * 1000,
  )
}

export const CITIZEN_STAGES = [
  'Report submitted',
  'Dispatcher verification',
  'Hospital matching',
  'Waiting for hospital acceptance',
  'Destination confirmed',
  'Ambulance assigned',
  'Ambulance en route',
  'Ambulance arrived',
  'Patient handover completed',
] as const

const STAGE_FOR_STATUS: Record<Incident['status'], number> = {
  reported: 1,
  verified: 2,
  awaiting_acceptance: 3,
  destination_confirmed: 5,
  ambulance_assigned: 6,
  en_route_scene: 6,
  on_scene: 7,
  transporting: 7,
  arrived: 8,
  closed: 9,
}

function eventAt(incident: Incident, match: (action: string) => boolean) {
  return incident.audit.find((event) => match(event.action))?.at
}

export type CitizenStage = { label: string; at?: number; detail?: string }

/**
 * Maps the shared incident status onto the nine citizen-facing stages. `current` is
 * the index of the stage in progress (9 when everything is complete).
 */
export function citizenTracking(incident: Incident, hospitals: Hospital[], ambulances: Ambulance[]) {
  const destination = hospitals.find((hospital) => hospital.id === incident.destinationHospitalId)
  const unit = ambulances.find((ambulance) => ambulance.id === incident.ambulanceId)
  const pending = incident.offers.find((offer) => offer.status === 'pending')
  const accepted = incident.offers.find((offer) => offer.status === 'accepted')
  const firstOffer = incident.offers[0]
  const declines = incident.offers.filter((offer) => offer.status !== 'accepted' && offer.status !== 'pending').length

  let current = STAGE_FOR_STATUS[incident.status]
  if (incident.status === 'awaiting_acceptance' && !pending) current = 2
  if (incident.status === 'ambulance_assigned' || incident.status === 'destination_confirmed') {
    current = incident.ambulanceId ? 6 : 5
  }

  const stages: CitizenStage[] = [
    { label: CITIZEN_STAGES[0], at: incident.reportedAt, detail: `Reference ${incident.id}` },
    { label: CITIZEN_STAGES[1], at: incident.verification.checkedAt, detail: current === 1 ? 'A dispatcher is reviewing your report.' : undefined },
    {
      label: CITIZEN_STAGES[2],
      at: firstOffer?.sentAt,
      detail:
        current === 2
          ? incident.escalated
            ? 'No automatic match available. The duty manager is arranging a hospital.'
            : 'Finding a hospital with the right care and capacity.'
          : undefined,
    },
    {
      label: CITIZEN_STAGES[3],
      at: pending?.sentAt ?? accepted?.sentAt,
      detail:
        current === 3
          ? declines > 0
            ? `Previous hospital unavailable. Asking the next best hospital (attempt ${declines + 1}).`
            : 'A hospital has been asked to accept the patient.'
          : undefined,
    },
    { label: CITIZEN_STAGES[4], at: accepted?.respondedAt, detail: destination ? destination.name : undefined },
    { label: CITIZEN_STAGES[5], at: eventAt(incident, (action) => action.startsWith('Unit ') && action.endsWith(' assigned')), detail: unit ? `${unit.callSign} · ${unit.level === 'ALS' ? 'Advanced' : 'Basic'} life support` : undefined },
    { label: CITIZEN_STAGES[6], at: eventAt(incident, (action) => action === 'Unit mobilised to scene') },
    {
      label: CITIZEN_STAGES[7],
      at: eventAt(incident, (action) => action === 'Unit arrived on scene'),
      detail:
        incident.status === 'on_scene'
          ? 'Crew is with the patient.'
          : incident.status === 'transporting'
            ? `Patient on the way to ${destination?.shortName ?? 'hospital'}.`
            : incident.arrivalConfirmedAt
              ? `Reached ${destination?.shortName ?? 'hospital'}.`
              : undefined,
    },
    { label: CITIZEN_STAGES[8], at: incident.status === 'closed' ? incident.audit.at(-1)?.at : undefined },
  ]

  return { stages, current, destination, unit }
}

/** Simulated ETA in seconds, using the same unit speeds as the engine's `tick`. */
export function simulatedEtaSeconds(incident: Incident, unit: Ambulance | undefined, destination: Hospital | undefined) {
  if (!unit) return undefined
  if (unit.status === 'en_route_scene' || unit.status === 'assigned') return distance(unit.position, incident.position) / 0.35
  if (unit.status === 'transporting' && destination) return distance(unit.position, destination.position) / 0.3
  return undefined
}
