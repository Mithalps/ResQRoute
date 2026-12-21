/**
 * Demo-only stand-in for the rest of the network when a single console is open.
 * It never changes state itself: it proposes ordinary `DispatchCommand`s that are
 * applied by the shared `dispatchReducer`, so every rule (single acceptance, late
 * rejection, automatic fallback) is enforced exactly as it is for real users.
 */
import { rankAmbulances } from './matching'
import type { DispatchCommand, Incident } from './types'
import type { DispatchState } from './workflow'

/** Seconds the simulated dispatcher, crews and other hospitals wait before acting. */
export const SIM_DELAYS = {
  verify: 20,
  requestHospital: 6,
  otherHospitalAccepts: 14,
  escalateExhausted: 5,
  assignUnit: 6,
  mobilise: 5,
  reachScene: 15,
  leaveScene: 12,
  otherHospitalArrival: 25,
  otherHospitalHandover: 15,
} as const

function secondsSinceLastEvent(incident: Incident, now: number) {
  const last = incident.audit.at(-1)?.at ?? incident.reportedAt
  return (now - last) / 1000
}

/**
 * Commands the simulated network would issue at `state.now`. Offers addressed to
 * the operator's hospital, its arrival confirmation and its handover are left to
 * the person at the console.
 */
export function simulateNetwork(state: DispatchState, operatorHospitalId: string): DispatchCommand[] {
  const commands: DispatchCommand[] = []
  const reserved = new Set<string>()

  for (const incident of state.incidents) {
    const idle = secondsSinceLastEvent(incident, state.now)
    const toOperator = incident.destinationHospitalId === operatorHospitalId

    switch (incident.status) {
      case 'reported':
        if (idle >= SIM_DELAYS.verify) commands.push({ type: 'verify_incident', incidentId: incident.id })
        break
      case 'verified':
        if (idle >= SIM_DELAYS.requestHospital) commands.push({ type: 'request_hospital', incidentId: incident.id })
        break
      case 'awaiting_acceptance': {
        const pending = incident.offers.find((offer) => offer.status === 'pending')
        if (pending) {
          const waited = (state.now - pending.sentAt) / 1000
          if (pending.hospitalId !== operatorHospitalId && waited >= SIM_DELAYS.otherHospitalAccepts) {
            commands.push({
              type: 'hospital_response',
              incidentId: incident.id,
              offerId: pending.id,
              hospitalId: pending.hospitalId,
              response: 'accepted',
            })
          }
        } else if (!incident.destinationHospitalId && !incident.escalated && idle >= SIM_DELAYS.escalateExhausted) {
          commands.push({ type: 'escalate', incidentId: incident.id })
        }
        break
      }
      case 'destination_confirmed': {
        if (idle < SIM_DELAYS.assignUnit) break
        const unit = rankAmbulances(incident, state.ambulances).find((entry) => !reserved.has(entry.ambulance.id))
        if (unit) {
          reserved.add(unit.ambulance.id)
          commands.push({ type: 'assign_ambulance', incidentId: incident.id, ambulanceId: unit.ambulance.id })
        }
        break
      }
      case 'ambulance_assigned':
        if (idle >= SIM_DELAYS.mobilise) commands.push({ type: 'advance_incident', incidentId: incident.id })
        break
      case 'en_route_scene':
        if (idle >= SIM_DELAYS.reachScene) commands.push({ type: 'advance_incident', incidentId: incident.id })
        break
      case 'on_scene':
        if (idle >= SIM_DELAYS.leaveScene) commands.push({ type: 'advance_incident', incidentId: incident.id })
        break
      case 'transporting':
        if (!toOperator && idle >= SIM_DELAYS.otherHospitalArrival) commands.push({ type: 'advance_incident', incidentId: incident.id })
        break
      case 'arrived':
        if (!toOperator && idle >= SIM_DELAYS.otherHospitalHandover) commands.push({ type: 'advance_incident', incidentId: incident.id })
        break
    }
  }

  return commands
}
