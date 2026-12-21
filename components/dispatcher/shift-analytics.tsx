import type { Hospital, Incident } from '@/lib/dispatch/types'
import { Panel, SimulatedTag } from './panel'

export function ShiftAnalytics({ incidents, hospitals }: { incidents: Incident[]; hospitals: Hospital[] }) {
  const offers = incidents.flatMap((incident) => incident.offers)
  const resolved = offers.filter((offer) => offer.status !== 'pending')
  const accepted = offers.filter((offer) => offer.status === 'accepted')
  const responded = offers.filter((offer) => offer.respondedAt && (offer.status === 'accepted' || offer.status === 'declined'))
  const avgResponse = responded.length
    ? Math.round(responded.reduce((sum, offer) => sum + ((offer.respondedAt ?? 0) - offer.sentAt), 0) / responded.length / 1000)
    : 0

  const stats = [
    { label: 'Offers sent', value: String(offers.length) },
    { label: 'Acceptance rate', value: resolved.length ? `${Math.round((accepted.length / resolved.length) * 100)}%` : '—' },
    { label: 'Avg hospital response', value: `${avgResponse}s` },
    { label: 'Automatic fallbacks', value: String(offers.filter((offer) => offer.automatic).length) },
    { label: 'Escalations', value: String(incidents.filter((incident) => incident.escalated).length) },
    { label: 'Closed this shift', value: String(incidents.filter((incident) => incident.status === 'closed').length) },
  ]

  const perHospital = hospitals
    .map((hospital) => {
      const own = offers.filter((offer) => offer.hospitalId === hospital.id && offer.status !== 'pending')
      return { hospital, total: own.length, accepted: own.filter((offer) => offer.status === 'accepted').length }
    })
    .filter((entry) => entry.total > 0)

  return (
    <Panel id="analytics" title="Shift analytics" eyebrow="Current session" actions={<SimulatedTag label="Simulated session" />}>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {stats.map((stat) => (
          <div key={stat.label} className="flex flex-col gap-1 rounded-md border border-border p-3">
            <dt className="text-xs font-semibold text-muted-foreground">{stat.label}</dt>
            <dd className="font-mono text-2xl font-semibold tabular-nums">{stat.value}</dd>
          </div>
        ))}
      </dl>
      {perHospital.length > 0 ? (
        <section aria-label="Acceptance by hospital" className="flex flex-col gap-2">
          <h3 className="text-xs font-bold tracking-wide text-muted-foreground uppercase">Acceptance by hospital</h3>
          <ul className="flex flex-col gap-2">
            {perHospital.map(({ hospital, total, accepted: acceptedCount }) => (
              <li key={hospital.id} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 text-sm">
                <span className="truncate">{hospital.shortName}</span>
                <span className="flex h-2 overflow-hidden rounded-sm bg-emergency-subtle" aria-hidden>
                  <span className="bg-success" style={{ width: `${(acceptedCount / total) * 100}%` }} />
                </span>
                <span className="font-mono text-xs tabular-nums">
                  {acceptedCount}/{total} accepted
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </Panel>
  )
}
