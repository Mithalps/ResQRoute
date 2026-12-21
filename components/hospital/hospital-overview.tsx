import { Ambulance, BedDouble, BellRing, HeartPulse, ShieldPlus } from 'lucide-react'
import { MetricTile } from '@/components/resq/metric-tile'
import { ToneBadge } from '@/components/dispatcher/panel'
import type { HospitalStaff } from '@/lib/dispatch/hospital'
import { CAPABILITY_LABELS, type Hospital } from '@/lib/dispatch/types'

const STATUS_META = {
  open: { label: 'Accepting patients', tone: 'success' },
  limited: { label: 'Limited capacity', tone: 'warning' },
  diversion: { label: 'On diversion', tone: 'emergency' },
} as const

type HospitalOverviewProps = {
  hospital: Hospital
  staff: HospitalStaff
  pendingCount: number
  inboundCount: number
}

export function HospitalOverview({ hospital, staff, pendingCount, inboundCount }: HospitalOverviewProps) {
  const status = STATUS_META[hospital.status]

  return (
    <section id="capacity" aria-labelledby="hospital-identity" className="flex scroll-mt-20 flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 shadow-elevation-1 md:flex-row md:items-start md:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="font-mono text-xs font-medium tracking-widest text-muted-foreground uppercase">
            Receiving hospital · {hospital.id.toUpperCase()}
          </span>
          <h2 id="hospital-identity" className="text-xl font-extrabold tracking-tight text-balance">
            {hospital.name}
          </h2>
          <p className="text-sm text-muted-foreground">
            {hospital.address} · On duty: {staff.name}, {staff.role}
          </p>
          <ul aria-label="Clinical capabilities" className="flex flex-wrap gap-1.5 pt-2">
            {hospital.capabilities.map((capability) => (
              <li key={capability}>
                <ToneBadge tone="neutral">{CAPABILITY_LABELS[capability]}</ToneBadge>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-wrap items-center gap-2 md:flex-col md:items-end">
          <ToneBadge tone={status.tone}>{status.label}</ToneBadge>
          <span className="font-mono text-xs text-muted-foreground">Response window {hospital.responseWindowSec}s</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <MetricTile
          label="Offers to answer"
          value={String(pendingCount)}
          icon={BellRing}
          status={pendingCount > 0 ? 'emergency' : 'default'}
        />
        <MetricTile label="Inbound patients" value={String(inboundCount)} icon={Ambulance} />
        <MetricTile label="ED beds free" value={String(hospital.edBeds.available)} unit={`/ ${hospital.edBeds.total}`} icon={BedDouble} />
        <MetricTile
          label="ICU beds free"
          value={String(hospital.icuBeds.available)}
          unit={`/ ${hospital.icuBeds.total}`}
          icon={HeartPulse}
          status={hospital.icuBeds.available === 0 ? 'warning' : 'default'}
        />
        <MetricTile
          label="Trauma bay"
          value={hospital.traumaBayOpen ? 'Open' : 'Closed'}
          icon={ShieldPlus}
          status={hospital.traumaBayOpen ? 'default' : 'warning'}
          className="col-span-2 md:col-span-1"
        />
      </div>
    </section>
  )
}
