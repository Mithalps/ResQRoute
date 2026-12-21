import type { Ambulance, Capability, Hospital, HospitalOffer, Incident, MapPoint } from './types'

export const SCORE_WEIGHTS = {
  capability: 40,
  travel: 30,
  capacity: 20,
  status: 10,
} as const

export type ScoreBreakdown = Record<keyof typeof SCORE_WEIGHTS, number>

export type HospitalRanking = {
  hospital: Hospital
  rank: number | null
  eligible: boolean
  ineligibleReason?: string
  travelMinutes: number
  matched: Capability[]
  missing: Capability[]
  breakdown: ScoreBreakdown
  total: number
  latestOffer?: HospitalOffer
}

export function distance(a: MapPoint, b: MapPoint) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/** Converts schematic map distance into a simulated blue-light travel time. */
export function travelMinutes(a: MapPoint, b: MapPoint) {
  return Math.max(2, Math.round(2 + distance(a, b) * 0.32))
}

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value))

export function rankHospitals(incident: Incident, hospitals: Hospital[]): HospitalRanking[] {
  const required = incident.requiredCapabilities

  const scored = hospitals.map((hospital) => {
    const matched = required.filter((capability) => hospital.capabilities.includes(capability))
    const missing = required.filter((capability) => !hospital.capabilities.includes(capability))
    const coverage = required.length === 0 ? 1 : matched.length / required.length
    const minutes = travelMinutes(incident.position, hospital.position)
    const needsIcu = required.includes('icu')

    const edRatio = hospital.edBeds.total === 0 ? 0 : hospital.edBeds.available / hospital.edBeds.total
    const capacityFactor = clamp(edRatio * 2.5) * 0.6 + (hospital.icuBeds.available > 0 ? 0.4 : 0)

    const breakdown: ScoreBreakdown = {
      capability: Math.round(coverage * SCORE_WEIGHTS.capability),
      travel: Math.round(clamp(1 - (minutes - 3) / 30) * SCORE_WEIGHTS.travel),
      capacity: Math.round(capacityFactor * SCORE_WEIGHTS.capacity),
      status: hospital.status === 'open' ? SCORE_WEIGHTS.status : hospital.status === 'limited' ? 5 : 0,
    }

    let ineligibleReason: string | undefined
    if (hospital.status === 'diversion') ineligibleReason = 'On diversion'
    else if (missing.length > 0) ineligibleReason = `Missing ${missing.length} required capabilit${missing.length === 1 ? 'y' : 'ies'}`
    else if (hospital.edBeds.available === 0) ineligibleReason = 'No ED capacity'
    else if (needsIcu && hospital.icuBeds.available === 0) ineligibleReason = 'No ICU bed'

    const offers = incident.offers.filter((offer) => offer.hospitalId === hospital.id)

    return {
      hospital,
      rank: null as number | null,
      eligible: !ineligibleReason,
      ineligibleReason,
      travelMinutes: minutes,
      matched,
      missing,
      breakdown,
      total: breakdown.capability + breakdown.travel + breakdown.capacity + breakdown.status,
      latestOffer: offers.at(-1),
    }
  })

  scored.sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1
    return b.total - a.total || a.travelMinutes - b.travelMinutes
  })

  let rank = 0
  for (const entry of scored) {
    if (entry.eligible) entry.rank = ++rank
  }

  return scored
}

/** Highest-ranked eligible hospital that has not already been offered this incident. */
export function nextCandidate(incident: Incident, hospitals: Hospital[]) {
  const offered = new Set(incident.offers.map((offer) => offer.hospitalId))
  return rankHospitals(incident, hospitals).find((entry) => entry.eligible && !offered.has(entry.hospital.id))
}

export function rankAmbulances(incident: Incident, ambulances: Ambulance[]) {
  return ambulances
    .filter((ambulance) => ambulance.status === 'available')
    .map((ambulance) => ({ ambulance, etaMinutes: travelMinutes(ambulance.position, incident.position) }))
    .sort((a, b) => {
      const levelPreference = incident.severity === 'critical' ? Number(b.ambulance.level === 'ALS') - Number(a.ambulance.level === 'ALS') : 0
      return levelPreference || a.etaMinutes - b.etaMinutes
    })
}
