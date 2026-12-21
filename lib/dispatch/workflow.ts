import { OBSERVATIONS, accidentLabel, findPossibleDuplicate, mapPointToGps, provisionalTriage } from './citizen'
import { distance, nextCandidate, rankHospitals } from './matching'
import type {
  Ambulance,
  AmbulanceStatus,
  AuditActor,
  AuditTone,
  DispatchCommand,
  DispatchSnapshot,
  Hospital,
  Incident,
  IncidentStatus,
  MapPoint,
} from './types'

export const WORKFLOW_STEPS = [
  { label: 'Reported' },
  { label: 'Verified' },
  { label: 'Hospital' },
  { label: 'Unit' },
  { label: 'To scene' },
  { label: 'On scene' },
  { label: 'Transport' },
  { label: 'Handover' },
]

const STEP_INDEX: Record<IncidentStatus, number> = {
  reported: 0,
  verified: 1,
  awaiting_acceptance: 2,
  destination_confirmed: 3,
  ambulance_assigned: 3,
  en_route_scene: 4,
  on_scene: 5,
  transporting: 6,
  arrived: 7,
  closed: 8,
}

export function workflowStep(status: IncidentStatus) {
  return STEP_INDEX[status]
}

type BadgeTone = 'emergency' | 'warning' | 'success' | 'info' | 'neutral'

export const STATUS_META: Record<IncidentStatus, { label: string; tone: BadgeTone }> = {
  reported: { label: 'Needs verification', tone: 'warning' },
  verified: { label: 'Needs hospital', tone: 'warning' },
  awaiting_acceptance: { label: 'Awaiting hospital', tone: 'warning' },
  destination_confirmed: { label: 'Needs unit', tone: 'info' },
  ambulance_assigned: { label: 'Unit assigned', tone: 'info' },
  en_route_scene: { label: 'Unit en route', tone: 'info' },
  on_scene: { label: 'On scene', tone: 'info' },
  transporting: { label: 'Transporting', tone: 'info' },
  arrived: { label: 'Arrived · handover', tone: 'success' },
  closed: { label: 'Closed', tone: 'neutral' },
}

export const AMBULANCE_STATUS_META: Record<AmbulanceStatus, { label: string; tone: BadgeTone }> = {
  available: { label: 'Available', tone: 'success' },
  assigned: { label: 'Assigned', tone: 'info' },
  en_route_scene: { label: 'En route to scene', tone: 'info' },
  on_scene: { label: 'On scene', tone: 'warning' },
  transporting: { label: 'Transporting', tone: 'info' },
  at_hospital: { label: 'At hospital', tone: 'neutral' },
  out_of_service: { label: 'Out of service', tone: 'neutral' },
}

const ADVANCE: Partial<
  Record<IncidentStatus, { next: IncidentStatus; unit: AmbulanceStatus; label: string; audit: string }>
> = {
  ambulance_assigned: { next: 'en_route_scene', unit: 'en_route_scene', label: 'Mark unit en route', audit: 'Unit mobilised to scene' },
  en_route_scene: { next: 'on_scene', unit: 'on_scene', label: 'Mark unit on scene', audit: 'Unit arrived on scene' },
  on_scene: { next: 'transporting', unit: 'transporting', label: 'Start transport', audit: 'Patient loaded, transport started' },
  transporting: { next: 'arrived', unit: 'at_hospital', label: 'Confirm hospital arrival', audit: 'Arrival at destination confirmed' },
  arrived: { next: 'closed', unit: 'available', label: 'Complete handover and close', audit: 'Clinical handover complete, incident closed' },
}

export type NextAction =
  | { kind: 'command'; label: string; command: DispatchCommand; variant: 'default' | 'emergency' | 'success' }
  | { kind: 'hint'; label: string }

export function nextAction(incident: Incident): NextAction | null {
  switch (incident.status) {
    case 'reported':
      return { kind: 'command', label: 'Mark report verified', variant: 'default', command: { type: 'verify_incident', incidentId: incident.id } }
    case 'verified':
      return { kind: 'command', label: 'Request top-ranked hospital', variant: 'default', command: { type: 'request_hospital', incidentId: incident.id } }
    case 'awaiting_acceptance':
      return incident.offers.some((offer) => offer.status === 'pending')
        ? { kind: 'hint', label: 'Waiting for hospital response' }
        : { kind: 'hint', label: 'No pending offer. Escalate or offer manually.' }
    case 'destination_confirmed':
      return { kind: 'hint', label: 'Assign an ambulance in Ambulance coordination' }
    case 'closed':
      return null
    default: {
      const step = ADVANCE[incident.status]
      if (!step) return null
      return {
        kind: 'command',
        label: step.label,
        variant: incident.status === 'transporting' || incident.status === 'arrived' ? 'success' : 'default',
        command: { type: 'advance_incident', incidentId: incident.id },
      }
    }
  }
}

export type DispatchState = {
  now: number
  seq: number
  selectedId: string
  autoFallback: boolean
  dispatcherName: string
  incidents: Incident[]
  hospitals: Hospital[]
  ambulances: Ambulance[]
}

export type DispatchAction =
  | DispatchCommand
  | { type: 'select_incident'; incidentId: string }
  | { type: 'tick'; seconds: number }

export function createInitialState(snapshot: DispatchSnapshot): DispatchState {
  const firstActive = [...snapshot.incidents].sort(bySeverityThenAge)[0]
  return {
    now: snapshot.generatedAt,
    seq: 1,
    selectedId: firstActive?.id ?? '',
    autoFallback: true,
    dispatcherName: snapshot.dispatcher.name,
    incidents: snapshot.incidents,
    hospitals: snapshot.hospitals,
    ambulances: snapshot.ambulances,
  }
}

const SEVERITY_ORDER = { critical: 0, serious: 1, stable: 2 } as const

export function bySeverityThenAge(a: Incident, b: Incident) {
  const closed = Number(a.status === 'closed') - Number(b.status === 'closed')
  return closed || SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.reportedAt - b.reportedAt
}

export const DECLINE_REASONS = [
  'Trauma bay occupied',
  'At ED capacity',
  'Neurosurgeon unavailable',
  'CT scanner offline',
]

type HospitalResponseCommand = Extract<DispatchCommand, { type: 'hospital_response' }>

export type ResponseRejection = 'unknown_offer' | 'wrong_hospital' | 'already_responded' | 'expired' | 'destination_taken'

export type ResponseVerdict = { ok: true } | { ok: false; code: ResponseRejection; message: string }

/**
 * Single source of truth for whether a hospital response may be applied. The reducer
 * enforces it and hospital consoles call it to explain a rejection to the user.
 */
export function validateHospitalResponse(state: DispatchState, command: HospitalResponseCommand): ResponseVerdict {
  const incident = state.incidents.find((item) => item.id === command.incidentId)
  const offer = incident?.offers.find((item) => item.id === command.offerId)
  if (!incident || !offer) return { ok: false, code: 'unknown_offer', message: 'This offer no longer exists.' }
  if (command.hospitalId && offer.hospitalId !== command.hospitalId) {
    return { ok: false, code: 'wrong_hospital', message: 'This offer is addressed to a different hospital.' }
  }
  if (incident.destinationHospitalId && incident.destinationHospitalId !== offer.hospitalId) {
    return { ok: false, code: 'destination_taken', message: 'Another hospital has already accepted this patient.' }
  }
  if (offer.status !== 'pending') {
    const label = offer.status === 'expired' ? 'timed out' : offer.status
    return { ok: false, code: offer.status === 'expired' ? 'expired' : 'already_responded', message: `This offer has already ${label}.` }
  }
  if (offer.expiresAt <= state.now) {
    return { ok: false, code: 'expired', message: 'The response window closed before this response arrived.' }
  }
  return { ok: true }
}

function canHospitalAdvance(incident: Incident, hospitalId: string, from: IncidentStatus) {
  return incident.destinationHospitalId === hospitalId && incident.status === from && Boolean(incident.ambulanceId)
}

export const canConfirmArrival = (incident: Incident, hospitalId: string) => canHospitalAdvance(incident, hospitalId, 'transporting')
export const canConfirmHandover = (incident: Incident, hospitalId: string) => canHospitalAdvance(incident, hospitalId, 'arrived')

type Draft = DispatchState

function nextId(draft: Draft, prefix: string) {
  draft.seq += 1
  return `${prefix}-${draft.seq}`
}

function log(
  draft: Draft,
  incident: Incident,
  actor: AuditActor,
  actorName: string,
  action: string,
  tone: AuditTone,
  detail?: string,
) {
  incident.audit = [...incident.audit, { id: nextId(draft, 'evt'), at: draft.now, actor, actorName, action, tone, detail }]
}

function hospitalName(draft: Draft, hospitalId: string) {
  return draft.hospitals.find((hospital) => hospital.id === hospitalId)?.name ?? hospitalId
}

function sendOffer(draft: Draft, incident: Incident, hospitalId: string | undefined, automatic: boolean) {
  const ranking = rankHospitals(incident, draft.hospitals)
  const target = hospitalId
    ? ranking.find((entry) => entry.hospital.id === hospitalId && entry.eligible)
    : nextCandidate(incident, draft.hospitals)

  if (!target) {
    incident.status = 'awaiting_acceptance'
    log(
      draft,
      incident,
      'system',
      'Matching engine',
      'Fallback exhausted',
      'emergency',
      'No remaining eligible hospital. Dispatcher escalation required.',
    )
    return
  }

  const offer = {
    id: nextId(draft, 'off'),
    hospitalId: target.hospital.id,
    status: 'pending' as const,
    rank: target.rank ?? 0,
    score: target.total,
    sentAt: draft.now,
    expiresAt: draft.now + target.hospital.responseWindowSec * 1000,
    automatic,
  }
  incident.offers = [...incident.offers, offer]
  incident.status = 'awaiting_acceptance'
  log(
    draft,
    incident,
    automatic ? 'system' : 'dispatcher',
    automatic ? 'Matching engine' : draft.dispatcherName,
    automatic ? `Automatic fallback to ${target.hospital.name}` : `Offer sent to ${target.hospital.name}`,
    'info',
    `Rank #${offer.rank} · score ${offer.score} · ${target.travelMinutes} min travel · ${target.hospital.responseWindowSec}s to respond`,
  )
}

function closeOffer(
  draft: Draft,
  incident: Incident,
  offerId: string,
  status: 'declined' | 'expired' | 'withdrawn',
  reason: string,
) {
  incident.offers = incident.offers.map((offer) =>
    offer.id === offerId ? { ...offer, status, respondedAt: draft.now, reason } : offer,
  )
}

function moveToward(from: MapPoint, to: MapPoint, step: number): MapPoint {
  const gap = distance(from, to)
  if (gap <= step) return to
  return { x: from.x + ((to.x - from.x) / gap) * step, y: from.y + ((to.y - from.y) / gap) * step }
}

function updateIncident(state: DispatchState, incidentId: string, mutate: (draft: Draft, incident: Incident) => void) {
  const draft: Draft = { ...state, incidents: [...state.incidents], ambulances: [...state.ambulances] }
  const index = draft.incidents.findIndex((incident) => incident.id === incidentId)
  if (index === -1) return state
  const incident = { ...draft.incidents[index] }
  mutate(draft, incident)
  draft.incidents[index] = incident
  return draft
}

function setAmbulance(draft: Draft, ambulanceId: string, patch: Partial<Ambulance>) {
  draft.ambulances = draft.ambulances.map((ambulance) => (ambulance.id === ambulanceId ? { ...ambulance, ...patch } : ambulance))
}

export function dispatchReducer(state: DispatchState, action: DispatchAction): DispatchState {
  switch (action.type) {
    case 'select_incident':
      return { ...state, selectedId: action.incidentId }

    case 'set_auto_fallback':
      return { ...state, autoFallback: action.enabled }

    case 'tick':
      return tick(state, action.seconds)

    case 'report_incident':
      return reportIncident(state, action)

    case 'verify_incident':
      return updateIncident(state, action.incidentId, (draft, incident) => {
        if (incident.status !== 'reported') return
        incident.status = 'verified'
        incident.verification = {
          ...incident.verification,
          status: 'verified',
          checkedAt: draft.now,
          method: `${incident.verification.method} · confirmed by dispatcher`,
        }
        log(draft, incident, 'dispatcher', draft.dispatcherName, 'Report verified', 'success', incident.verification.method)
      })

    case 'request_hospital':
      return updateIncident(state, action.incidentId, (draft, incident) => {
        if (incident.offers.some((offer) => offer.status === 'pending' || offer.status === 'accepted')) return
        if (incident.status !== 'verified' && incident.status !== 'awaiting_acceptance') return
        sendOffer(draft, incident, action.hospitalId, false)
      })

    case 'hospital_response': {
      const verdict = validateHospitalResponse(state, action)
      if (!verdict.ok) return recordRejectedResponse(state, action, verdict)

      return updateIncident(state, action.incidentId, (draft, incident) => {
        const offer = incident.offers.find((item) => item.id === action.offerId)
        if (!offer) return
        const name = hospitalName(draft, offer.hospitalId)
        const by = action.respondedBy ? ` · ${action.respondedBy}` : ''

        if (action.response === 'accepted') {
          incident.offers = incident.offers.map((item) => {
            if (item.id === offer.id) return { ...item, status: 'accepted', respondedAt: draft.now }
            if (item.status === 'pending') {
              return { ...item, status: 'withdrawn', respondedAt: draft.now, reason: `Superseded: accepted by ${name}` }
            }
            return item
          })
          incident.destinationHospitalId = offer.hospitalId
          incident.status = incident.ambulanceId ? 'ambulance_assigned' : 'destination_confirmed'
          log(draft, incident, 'hospital', name, 'Offer accepted', 'success', `Responded in ${Math.round((draft.now - offer.sentAt) / 1000)}s${by}`)
          return
        }

        const reason = action.reason ?? DECLINE_REASONS[draft.seq % DECLINE_REASONS.length]
        closeOffer(draft, incident, offer.id, 'declined', reason)
        log(draft, incident, 'hospital', name, 'Offer declined', 'emergency', `${reason}${by}`)
        if (draft.autoFallback) sendOffer(draft, incident, undefined, true)
      })
    }

    case 'confirm_arrival':
    case 'confirm_handover':
      return updateIncident(state, action.incidentId, (draft, incident) => {
        const allowed =
          action.type === 'confirm_arrival'
            ? canConfirmArrival(incident, action.hospitalId)
            : canConfirmHandover(incident, action.hospitalId)
        if (!allowed) return
        applyAdvance(draft, incident, { hospitalName: hospitalName(draft, action.hospitalId), respondedBy: action.respondedBy })
      })

    case 'trigger_fallback':
      return updateIncident(state, action.incidentId, (draft, incident) => {
        if (incident.destinationHospitalId) return
        const pending = incident.offers.find((offer) => offer.status === 'pending')
        if (pending) {
          closeOffer(draft, incident, pending.id, 'withdrawn', 'Withdrawn by dispatcher')
          log(draft, incident, 'dispatcher', draft.dispatcherName, `Offer to ${hospitalName(draft, pending.hospitalId)} withdrawn`, 'warning')
        }
        sendOffer(draft, incident, undefined, false)
      })

    case 'extend_offer':
      return updateIncident(state, action.incidentId, (draft, incident) => {
        const offer = incident.offers.find((item) => item.id === action.offerId && item.status === 'pending')
        if (!offer) return
        incident.offers = incident.offers.map((item) =>
          item.id === offer.id ? { ...item, expiresAt: item.expiresAt + action.seconds * 1000 } : item,
        )
        log(draft, incident, 'dispatcher', draft.dispatcherName, `Response window extended by ${action.seconds}s`, 'neutral', hospitalName(draft, offer.hospitalId))
      })

    case 'escalate':
      return updateIncident(state, action.incidentId, (draft, incident) => {
        if (incident.escalated) return
        incident.escalated = true
        log(draft, incident, 'dispatcher', draft.dispatcherName, 'Escalated to duty manager', 'emergency', 'Manual placement and clinical advice requested')
      })

    case 'assign_ambulance':
      return updateIncident(state, action.incidentId, (draft, incident) => {
        const unit = draft.ambulances.find((ambulance) => ambulance.id === action.ambulanceId)
        if (!unit || unit.status !== 'available' || incident.ambulanceId) return
        if (incident.status !== 'destination_confirmed') return
        incident.ambulanceId = unit.id
        incident.status = 'ambulance_assigned'
        setAmbulance(draft, unit.id, { status: 'assigned', incidentId: incident.id })
        log(draft, incident, 'dispatcher', draft.dispatcherName, `Unit ${unit.callSign} assigned`, 'info', `${unit.level} · ${unit.crew.join(', ')}`)
      })

    case 'advance_incident':
      return updateIncident(state, action.incidentId, (draft, incident) => applyAdvance(draft, incident))
  }
}

function nextIncidentId(incidents: Incident[]) {
  const highest = incidents.reduce((max, incident) => {
    const value = Number(incident.id.replace(/^INC-/, ''))
    return Number.isFinite(value) ? Math.max(max, value) : max
  }, 24800)
  return `INC-${highest + 1}`
}

type ReportCommand = Extract<DispatchCommand, { type: 'report_incident' }>

/** Creates an incident from a citizen report. Replaying the same `reportKey` is a no-op. */
function reportIncident(state: DispatchState, { reportKey, report }: ReportCommand): DispatchState {
  if (state.incidents.some((incident) => incident.reportKey === reportKey)) return state

  const triage = provisionalTriage(report)
  const duplicate = findPossibleDuplicate(state.incidents, report.position, state.now)
  const draft: Draft = { ...state, incidents: [...state.incidents] }
  const reporter = report.contactName?.trim() || 'Anonymous citizen'
  const observed = OBSERVATIONS.filter((rule) => report.observations.includes(rule.id)).map((rule) => rule.label)

  const incident: Incident = {
    id: nextIncidentId(state.incidents),
    title: `${accidentLabel(report.accidentType)}, citizen report`,
    severity: triage.severity,
    status: 'reported',
    reportedAt: state.now,
    source: 'Citizen app',
    reporter: report.contactPhone?.trim() ? `${reporter} · ${report.contactPhone.trim()}` : reporter,
    address: report.address,
    gps: report.gps ?? mapPointToGps(report.position),
    position: report.position,
    patients: triage.patients,
    injuries: triage.injuries,
    details: [
      observed.length ? `Observed: ${observed.join(', ')}.` : 'No injury observations given.',
      report.notes?.trim(),
    ]
      .filter(Boolean)
      .join(' '),
    verification: {
      status: 'unverified',
      method: report.locationMethod === 'device' ? 'Citizen app · device location' : 'Citizen app · manual location',
      notes: duplicate ? `Possible duplicate of ${duplicate.id}.` : 'Single citizen report, not yet corroborated.',
    },
    requiredCapabilities: triage.requiredCapabilities,
    offers: [],
    escalated: false,
    audit: [],
    reportKey,
  }

  log(draft, incident, 'citizen', reporter, 'Report submitted via Citizen app', 'emergency', `${report.address} · ${incident.patients} injured (est.)`)
  log(
    draft,
    incident,
    'system',
    'Triage rules',
    `Provisional severity: ${triage.severity}`,
    triage.severity === 'critical' ? 'emergency' : 'warning',
    'Rule-based from bystander observations. Not a diagnosis; dispatcher to confirm.',
  )
  if (duplicate) {
    log(draft, incident, 'system', 'Matching engine', `Possible duplicate of ${duplicate.id}`, 'warning', 'Reported within 15 min near the same location')
  }

  draft.incidents.push(incident)
  return draft
}

function recordRejectedResponse(state: DispatchState, command: HospitalResponseCommand, verdict: Extract<ResponseVerdict, { ok: false }>) {
  if (verdict.code === 'unknown_offer') return state
  return updateIncident(state, command.incidentId, (draft, incident) => {
    const offer = incident.offers.find((item) => item.id === command.offerId)
    const name = hospitalName(draft, command.hospitalId ?? offer?.hospitalId ?? '')
    const late = command.response === 'accepted' && (verdict.code === 'expired' || verdict.code === 'destination_taken')
    log(
      draft,
      incident,
      'system',
      'Matching engine',
      late ? `Late acceptance from ${name} rejected` : `Response from ${name} rejected`,
      'warning',
      verdict.message,
    )
  })
}

type HospitalActor = { hospitalName: string; respondedBy?: string }

function applyAdvance(draft: Draft, incident: Incident, byHospital?: HospitalActor) {
  const step = ADVANCE[incident.status]
  if (!step || !incident.ambulanceId) return
  const unit = draft.ambulances.find((ambulance) => ambulance.id === incident.ambulanceId)
  incident.status = step.next
  if (step.next === 'arrived') incident.arrivalConfirmedAt = draft.now
  if (unit) {
    const patch: Partial<Ambulance> = { status: step.unit }
    if (step.next === 'on_scene') patch.position = incident.position
    if (step.next === 'arrived') {
      const hospital = draft.hospitals.find((item) => item.id === incident.destinationHospitalId)
      if (hospital) patch.position = hospital.position
    }
    if (step.next === 'closed') patch.incidentId = undefined
    setAmbulance(draft, unit.id, patch)
  }

  if (byHospital) {
    log(
      draft,
      incident,
      'hospital',
      byHospital.hospitalName,
      step.next === 'arrived' ? 'Ambulance arrival confirmed by hospital' : 'Patient handover confirmed, incident closed',
      'success',
      [unit?.callSign, byHospital.respondedBy].filter(Boolean).join(' · ') || undefined,
    )
    return
  }

  log(
    draft,
    incident,
    step.next === 'closed' ? 'dispatcher' : 'ambulance',
    step.next === 'closed' ? draft.dispatcherName : unit?.callSign ?? 'Unit',
    step.audit,
    step.next === 'arrived' || step.next === 'closed' ? 'success' : 'info',
    step.next === 'arrived' || step.next === 'transporting'
      ? hospitalName(draft, incident.destinationHospitalId ?? '')
      : undefined,
  )
}

function tick(state: DispatchState, seconds: number): DispatchState {
  let draft: Draft = { ...state, now: state.now + seconds * 1000 }

  draft.ambulances = draft.ambulances.map((ambulance) => {
    const incident = draft.incidents.find((item) => item.id === ambulance.incidentId)
    if (!incident) return ambulance
    if (ambulance.status === 'en_route_scene') {
      return { ...ambulance, position: moveToward(ambulance.position, incident.position, 0.35 * seconds) }
    }
    if (ambulance.status === 'transporting') {
      const hospital = draft.hospitals.find((item) => item.id === incident.destinationHospitalId)
      if (hospital) return { ...ambulance, position: moveToward(ambulance.position, hospital.position, 0.3 * seconds) }
    }
    return ambulance
  })

  for (const incident of draft.incidents) {
    const expired = incident.offers.find((offer) => offer.status === 'pending' && offer.expiresAt <= draft.now)
    if (!expired) continue
    draft = updateIncident(draft, incident.id, (inner, target) => {
      closeOffer(inner, target, expired.id, 'expired', 'No response within window')
      log(inner, target, 'system', 'Matching engine', `Offer to ${hospitalName(inner, expired.hospitalId)} expired`, 'warning', 'No response within window')
      if (inner.autoFallback) sendOffer(inner, target, undefined, true)
    })
  }

  return draft
}
