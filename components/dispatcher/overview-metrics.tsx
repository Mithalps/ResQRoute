import { Ambulance, BellRing, Hospital, Siren } from 'lucide-react'
import { MetricTile } from '@/components/resq/metric-tile'
import type { DispatchState } from '@/lib/dispatch/workflow'

export function OverviewMetrics({ state }: { state: DispatchState }) {
  const active = state.incidents.filter((incident) => incident.status !== 'closed')
  const critical = active.filter((incident) => incident.severity === 'critical').length
  const awaiting = active.filter((incident) => incident.offers.some((offer) => offer.status === 'pending'))
  const stalled = active.filter(
    (incident) => incident.status === 'awaiting_acceptance' && !incident.offers.some((offer) => offer.status === 'pending'),
  ).length
  const confirmed = active.filter((incident) => incident.destinationHospitalId).length
  const available = state.ambulances.filter((ambulance) => ambulance.status === 'available').length
  const inService = state.ambulances.filter((ambulance) => ambulance.status !== 'out_of_service').length

  return (
    <section id="overview" aria-label="Operational overview" className="grid scroll-mt-20 grid-cols-2 gap-3 xl:grid-cols-4">
      <MetricTile
        label="Active incidents"
        value={String(active.length)}
        icon={Siren}
        status={critical > 0 ? 'emergency' : 'default'}
        trend={{ direction: 'up', text: `${critical} critical`, tone: critical > 0 ? 'emergency' : 'neutral' }}
      />
      <MetricTile
        label="Awaiting hospital acceptance"
        value={String(awaiting.length)}
        icon={BellRing}
        status={awaiting.length + stalled > 0 ? 'warning' : 'default'}
        trend={
          stalled > 0
            ? { direction: 'up', text: `${stalled} with no pending offer`, tone: 'emergency' }
            : { direction: 'down', text: 'All offers within window', tone: 'neutral' }
        }
      />
      <MetricTile
        label="Confirmed destinations"
        value={String(confirmed)}
        icon={Hospital}
        trend={{ direction: 'up', text: `of ${active.length} active`, tone: 'success' }}
      />
      <MetricTile
        label="Available ambulances"
        value={String(available)}
        unit={`/ ${inService}`}
        icon={Ambulance}
        status={available <= 1 ? 'warning' : 'default'}
        trend={{ direction: 'down', text: `${inService - available} committed`, tone: 'neutral' }}
      />
    </section>
  )
}
