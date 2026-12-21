'use client'

import { Ambulance, Building2, Clock, Plus } from 'lucide-react'
import { RouteTimeline } from '@/components/resq/route-timeline'
import { LiveIndicator, StatusBadge } from '@/components/resq/status-badge'
import { Button } from '@/components/ui/button'
import { citizenTracking, simulatedEtaSeconds } from '@/lib/dispatch/citizen'
import { formatClock, formatCountdown } from '@/lib/dispatch/format'
import type { Incident } from '@/lib/dispatch/types'
import type { DispatchState } from '@/lib/dispatch/workflow'
import { LocationMap, type MapMarker } from './location-map'

type TrackingViewProps = {
  state: DispatchState
  incident: Incident
  onNewReport: () => void
}

export function TrackingView({ state, incident, onNewReport }: TrackingViewProps) {
  const { stages, current, destination, unit } = citizenTracking(incident, state.hospitals, state.ambulances)
  const eta = simulatedEtaSeconds(incident, unit, destination)
  const complete = current >= stages.length
  const headline = complete ? 'Response complete' : stages[current]?.label ?? 'In progress'

  const markers: MapMarker[] = [{ id: 'scene', kind: 'incident', position: incident.position, label: 'Accident location' }]
  if (destination) markers.push({ id: 'hospital', kind: 'hospital', position: destination.position, label: destination.name })
  if (unit && incident.status !== 'closed') markers.push({ id: 'unit', kind: 'ambulance', position: unit.position, label: unit.callSign })

  const etaLabel = unit?.status === 'transporting' ? 'to hospital' : 'to you'

  return (
    <section aria-labelledby="tracking-title" className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-mono text-sm font-semibold tabular-nums text-muted-foreground">Ref {incident.id}</p>
          {complete ? <StatusBadge severity="stable" label="Completed" /> : <LiveIndicator label="Live updates" tone="primary" />}
        </div>
        <h1 id="tracking-title" className="text-2xl font-extrabold tracking-tight text-balance" aria-live="polite">
          {headline}
        </h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {incident.title} at {incident.address}. Reported {formatClock(incident.reportedAt, false)}.
        </p>
        {stages[current]?.detail ? <p className="text-sm leading-relaxed">{stages[current].detail}</p> : null}

        {eta !== undefined ? (
          <div className="flex items-center gap-2 rounded-md bg-primary/10 px-3 py-2 text-primary">
            <Clock className="size-5" aria-hidden />
            <span className="text-sm font-semibold">
              Estimated <span className="font-mono tabular-nums">{formatCountdown(Math.round(eta))}</span> {etaLabel}
            </span>
          </div>
        ) : null}
      </div>

      {destination || unit ? (
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {destination ? (
            <div className="flex gap-3 rounded-lg border border-border bg-card p-4">
              <Building2 className="mt-0.5 size-5 shrink-0 text-success" aria-hidden />
              <div className="flex flex-col">
                <dt className="text-xs font-semibold text-muted-foreground uppercase">Hospital</dt>
                <dd className="text-sm font-semibold text-pretty">{destination.name}</dd>
              </div>
            </div>
          ) : null}
          {unit ? (
            <div className="flex gap-3 rounded-lg border border-border bg-card p-4">
              <Ambulance className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
              <div className="flex flex-col">
                <dt className="text-xs font-semibold text-muted-foreground uppercase">Ambulance</dt>
                <dd className="text-sm font-semibold">
                  {unit.callSign} · {unit.level === 'ALS' ? 'Advanced life support' : 'Basic life support'}
                </dd>
              </div>
            </div>
          ) : null}
        </dl>
      ) : null}

      <LocationMap markers={markers} label="Map showing the accident, ambulance and hospital" />

      <div className="rounded-lg border border-border bg-card p-5">
        <h2 className="mb-4 text-base font-bold">Progress</h2>
        <RouteTimeline
          orientation="vertical"
          current={current}
          steps={stages.map((stage) => ({
            label: stage.label,
            time: stage.at ? formatClock(stage.at, false) : undefined,
            detail: stage.detail,
          }))}
        />
      </div>

      <div className="flex flex-col gap-3">
        <p className="text-sm leading-relaxed text-muted-foreground">
          Stay safe and away from traffic. If the situation gets worse, call 112.
        </p>
        <Button type="button" variant="outline" onClick={onNewReport} className="min-h-11 self-start">
          <Plus aria-hidden />
          Report another accident
        </Button>
      </div>
    </section>
  )
}
