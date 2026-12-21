/**
 * Read-only hospital views over the shared dispatch state. Nothing here mutates
 * state: hospital actions go through the same `dispatchReducer` commands as the
 * dispatcher console.
 */
import { travelMinutes } from './matching'
import type { Ambulance, AuditEvent, Hospital, HospitalOffer, Incident } from './types'
import type { DispatchState } from './workflow'

export type HospitalStaff = { name: string; initials: string; role: string }

/** Synthetic duty staff, one per demo hospital. */
export const DEMO_HOSPITAL_STAFF: Record<string, HospitalStaff> = {
  'hsp-riverside': { name: 'Dr A. Lindqvist', initials: 'AL', role: 'ED consultant in charge' },
  'hsp-stmary': { name: 'Dr K. Oyelaran', initials: 'KO', role: 'Trauma team leader' },
  'hsp-northgate': { name: 'S. Romero', initials: 'SR', role: 'ED nurse in charge' },
  'hsp-harbourside': { name: 'M. Delacroix', initials: 'MD', role: 'ED nurse in charge' },
  'hsp-westfield': { name: 'Dr P. Varga', initials: 'PV', role: 'ED consultant in charge' },
  'hsp-eastbrook': { name: 'Dr L. Achterberg', initials: 'LA', role: 'Paediatric ED lead' },
}

export const DEFAULT_HOSPITAL_ID = 'hsp-riverside'

export function staffFor(hospitalId: string): HospitalStaff {
  return DEMO_HOSPITAL_STAFF[hospitalId] ?? { name: 'Duty clinician', initials: 'DC', role: 'Emergency department' }
}

export type OfferView = 'pending' | 'accepted' | 'declined' | 'timed_out' | 'withdrawn' | 'superseded'

type Tone = 'emergency' | 'warning' | 'success' | 'info' | 'neutral'

export const OFFER_VIEW_META: Record<OfferView, { label: string; tone: Tone; description: string }> = {
  pending: { label: 'Awaiting your response', tone: 'warning', description: 'Respond before the window closes.' },
  accepted: { label: 'Accepted', tone: 'success', description: 'You are the confirmed destination.' },
  declined: { label: 'Declined', tone: 'emergency', description: 'Declined by your team. Automatic fallback ran.' },
  timed_out: { label: 'Timed out', tone: 'neutral', description: 'No response within the window. Automatic fallback ran.' },
  withdrawn: { label: 'Withdrawn', tone: 'neutral', description: 'Withdrawn by dispatch before you responded.' },
  superseded: { label: 'Superseded', tone: 'info', description: 'The patient was placed with another hospital.' },
}

export function offerView(incident: Incident, offer: HospitalOffer): OfferView {
  if (offer.status === 'pending') return 'pending'
  if (offer.status === 'accepted') return 'accepted'
  if (offer.status === 'declined') return 'declined'
  if (offer.status === 'expired') return 'timed_out'
  const placedElsewhere = Boolean(incident.destinationHospitalId && incident.destinationHospitalId !== offer.hospitalId)
  return placedElsewhere || offer.reason?.startsWith('Superseded') ? 'superseded' : 'withdrawn'
}

export type HospitalOfferEntry = {
  incident: Incident
  offer: HospitalOffer
  view: OfferView
  placedWith?: Hospital
}

/** Every offer addressed to this hospital, and only those. */
export function hospitalOffers(state: DispatchState, hospitalId: string): HospitalOfferEntry[] {
  const entries: HospitalOfferEntry[] = []
  for (const incident of state.incidents) {
    for (const offer of incident.offers) {
      if (offer.hospitalId !== hospitalId) continue
      const placedWith =
        incident.destinationHospitalId && incident.destinationHospitalId !== hospitalId
          ? state.hospitals.find((hospital) => hospital.id === incident.destinationHospitalId)
          : undefined
      entries.push({ incident, offer, view: offerView(incident, offer), placedWith })
    }
  }
  return entries.sort((a, b) => b.offer.sentAt - a.offer.sentAt)
}

export type InboundPatient = {
  incident: Incident
  ambulance?: Ambulance
  etaMinutes?: number
}

const INBOUND_ORDER: Partial<Record<Incident['status'], number>> = {
  arrived: 0,
  transporting: 1,
  on_scene: 2,
  en_route_scene: 3,
  ambulance_assigned: 4,
  destination_confirmed: 5,
}

/** Simulated minutes until the unit reaches this hospital, from its schematic position. */
function etaToHospital(incident: Incident, ambulance: Ambulance | undefined, hospital: Hospital) {
  if (!ambulance) return undefined
  switch (incident.status) {
    case 'transporting':
      return travelMinutes(ambulance.position, hospital.position)
    case 'on_scene':
      return travelMinutes(incident.position, hospital.position) + 4
    case 'ambulance_assigned':
    case 'en_route_scene':
      return travelMinutes(ambulance.position, incident.position) + 6 + travelMinutes(incident.position, hospital.position)
    default:
      return undefined
  }
}

export function inboundPatients(state: DispatchState, hospitalId: string): InboundPatient[] {
  const hospital = state.hospitals.find((item) => item.id === hospitalId)
  if (!hospital) return []
  return state.incidents
    .filter((incident) => incident.destinationHospitalId === hospitalId && incident.status !== 'closed')
    .map((incident) => {
      const ambulance = state.ambulances.find((item) => item.id === incident.ambulanceId)
      return { incident, ambulance, etaMinutes: etaToHospital(incident, ambulance, hospital) }
    })
    .sort((a, b) => (INBOUND_ORDER[a.incident.status] ?? 9) - (INBOUND_ORDER[b.incident.status] ?? 9))
}

export function completedHandovers(state: DispatchState, hospitalId: string) {
  return state.incidents.filter((incident) => incident.destinationHospitalId === hospitalId && incident.status === 'closed')
}

export type HospitalActivity = AuditEvent & { incidentId: string }

/**
 * Audit events this hospital is entitled to see: anything naming it, plus the
 * journey of patients it has accepted. Other hospitals' decisions stay hidden.
 */
export function hospitalActivity(state: DispatchState, hospitalId: string): HospitalActivity[] {
  const hospital = state.hospitals.find((item) => item.id === hospitalId)
  if (!hospital) return []
  const events: HospitalActivity[] = []
  for (const incident of state.incidents) {
    const accepted = incident.offers.find((offer) => offer.hospitalId === hospitalId && offer.status === 'accepted')
    const acceptedAt = incident.destinationHospitalId === hospitalId ? accepted?.respondedAt : undefined
    for (const event of incident.audit) {
      const names = event.actorName === hospital.name || event.action.includes(hospital.name) || event.detail?.includes(hospital.name)
      const journey = acceptedAt !== undefined && event.at >= acceptedAt
      if (names || journey) events.push({ ...event, incidentId: incident.id })
    }
  }
  return events.sort((a, b) => b.at - a.at)
}
