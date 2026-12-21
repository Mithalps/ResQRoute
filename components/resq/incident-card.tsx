import { Ambulance, Clock, MapPin } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { INCIDENT_STAGES, RouteTimeline } from './route-timeline'
import { StatusBadge, type Severity } from './status-badge'

type IncidentCardProps = {
  incidentId: string
  title: string
  severity: Severity
  location: string
  unit?: string
  eta?: string
  stage: number
  actions?: ReactNode
  className?: string
}

export function IncidentCard({
  incidentId,
  title,
  severity,
  location,
  unit,
  eta,
  stage,
  actions,
  className,
}: IncidentCardProps) {
  const critical = severity === 'critical'

  return (
    <article
      aria-labelledby={`${incidentId}-title`}
      className={cn(
        'flex flex-col gap-4 rounded-lg border bg-card p-5 text-card-foreground',
        critical ? 'border-emergency/50 shadow-emergency' : 'border-border shadow-elevation-1',
        className,
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="font-mono text-xs font-medium tracking-wider text-muted-foreground uppercase">
            {incidentId}
          </span>
          <h3 id={`${incidentId}-title`} className="text-base font-bold text-pretty">
            {title}
          </h3>
        </div>
        <StatusBadge severity={severity} solid={critical} />
      </header>

      <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
        <div className="flex items-center gap-2">
          <dt>
            <MapPin className="size-4 text-muted-foreground" aria-hidden />
            <span className="sr-only">Location</span>
          </dt>
          <dd className="truncate">{location}</dd>
        </div>
        {unit ? (
          <div className="flex items-center gap-2">
            <dt>
              <Ambulance className="size-4 text-muted-foreground" aria-hidden />
              <span className="sr-only">Assigned unit</span>
            </dt>
            <dd className="font-mono">{unit}</dd>
          </div>
        ) : null}
        {eta ? (
          <div className="flex items-center gap-2">
            <dt>
              <Clock className="size-4 text-muted-foreground" aria-hidden />
              <span className="sr-only">Estimated arrival</span>
            </dt>
            <dd className="font-mono font-semibold tabular-nums">ETA {eta}</dd>
          </div>
        ) : null}
      </dl>

      <RouteTimeline steps={INCIDENT_STAGES} current={stage} tone={critical ? 'emergency' : 'primary'} />

      {actions ? <footer className="flex flex-wrap gap-2 border-t border-border pt-4">{actions}</footer> : null}
    </article>
  )
}
