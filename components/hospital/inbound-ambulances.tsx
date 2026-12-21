'use client'

import { Ambulance, CheckCheck, ClipboardCheck } from 'lucide-react'
import { EmptyState, Panel, ToneBadge } from '@/components/dispatcher/panel'
import { RouteTimeline, type RouteStep } from '@/components/resq/route-timeline'
import { StatusBadge } from '@/components/resq/status-badge'
import { Button } from '@/components/ui/button'
import { formatClock } from '@/lib/dispatch/format'
import type { InboundPatient } from '@/lib/dispatch/hospital'
import { CAPABILITY_LABELS, type Incident, type IncidentStatus } from '@/lib/dispatch/types'
import { AMBULANCE_STATUS_META, canConfirmArrival, canConfirmHandover } from '@/lib/dispatch/workflow'
import { cn } from '@/lib/utils'

const INBOUND_STEPS: RouteStep[] = [
  { label: 'Accepted' },
  { label: 'Unit assigned' },
  { label: 'On scene' },
  { label: 'Departed' },
  { label: 'Arrived' },
  { label: 'Handover' },
]

const INBOUND_STEP: Partial<Record<IncidentStatus, number>> = {
  destination_confirmed: 1,
  ambulance_assigned: 2,
  en_route_scene: 2,
  on_scene: 3,
  transporting: 4,
  arrived: 5,
  closed: 6,
}

const WAITING_HINT: Partial<Record<IncidentStatus, string>> = {
  destination_confirmed: 'Dispatch is assigning an ambulance.',
  ambulance_assigned: 'Unit assigned and preparing to mobilise.',
  en_route_scene: 'Unit is travelling to the scene.',
  on_scene: 'Crew is treating the patient on scene.',
}

type InboundAmbulancesProps = {
  hospitalId: string
  inbound: InboundPatient[]
  completed: Incident[]
  onConfirmArrival: (incidentId: string) => void
  onConfirmHandover: (incidentId: string) => void
}

export function InboundAmbulances({ hospitalId, inbound, completed, onConfirmArrival, onConfirmHandover }: InboundAmbulancesProps) {
  return (
    <Panel id="inbound" title="Confirmed inbound patients" eyebrow={`${inbound.length} confirmed to this hospital`}>
      {inbound.length === 0 ? (
        <EmptyState title="No confirmed patients inbound">
          Patients appear here once your team accepts an offer. Arrival and handover are confirmed from this panel.
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-4">
          {inbound.map((patient) => (
            <li key={patient.incident.id}>
              <InboundCard
                patient={patient}
                hospitalId={hospitalId}
                onConfirmArrival={onConfirmArrival}
                onConfirmHandover={onConfirmHandover}
              />
            </li>
          ))}
        </ul>
      )}

      {completed.length > 0 ? (
        <section aria-labelledby="completed-heading" className="flex flex-col gap-2">
          <h3 id="completed-heading" className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
            Completed handovers
          </h3>
          <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
            {completed.map((incident) => (
              <li key={incident.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <span className="min-w-0 truncate">
                  <span className="font-mono text-xs">{incident.id}</span> · {incident.title}
                </span>
                <ToneBadge tone="success">
                  <CheckCheck aria-hidden />
                  Handed over
                </ToneBadge>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </Panel>
  )
}

type InboundCardProps = {
  patient: InboundPatient
  hospitalId: string
  onConfirmArrival: (incidentId: string) => void
  onConfirmHandover: (incidentId: string) => void
}

function InboundCard({ patient, hospitalId, onConfirmArrival, onConfirmHandover }: InboundCardProps) {
  const { incident, ambulance, etaMinutes } = patient
  const arrival = canConfirmArrival(incident, hospitalId)
  const handover = canConfirmHandover(incident, hospitalId)
  const unitMeta = ambulance ? AMBULANCE_STATUS_META[ambulance.status] : null
  const titleId = `inbound-${incident.id}`

  return (
    <article
      aria-labelledby={titleId}
      className={cn(
        'flex flex-col gap-4 rounded-lg border bg-card p-4',
        arrival || handover ? 'border-success/50' : 'border-border',
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="font-mono text-xs font-medium tracking-wider text-muted-foreground uppercase">{incident.id}</span>
          <h3 id={titleId} className="text-base font-bold text-pretty">
            {incident.title}
          </h3>
        </div>
        <StatusBadge severity={incident.severity} />
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-muted/60 p-3">
        {ambulance ? (
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-navy text-navy-foreground">
              <Ambulance className="size-5" aria-hidden />
            </span>
            <div className="flex min-w-0 flex-col">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-semibold">{ambulance.callSign}</span>
                <ToneBadge tone="neutral">{ambulance.level}</ToneBadge>
                {unitMeta ? <ToneBadge tone={unitMeta.tone}>{unitMeta.label}</ToneBadge> : null}
              </span>
              <span className="truncate text-sm text-muted-foreground">Crew: {ambulance.crew.join(', ')}</span>
            </div>
          </div>
        ) : (
          <span className="text-sm text-muted-foreground">Awaiting ambulance assignment</span>
        )}
        <div className="flex flex-col items-end">
          <span className="text-xs font-semibold text-muted-foreground">
            {incident.status === 'arrived' ? 'Arrived' : 'Simulated ETA'}
          </span>
          <span className="font-mono text-2xl font-semibold tabular-nums">
            {incident.status === 'arrived' && incident.arrivalConfirmedAt
              ? formatClock(incident.arrivalConfirmedAt, false)
              : etaMinutes !== undefined
                ? `${etaMinutes} min`
                : '—'}
          </span>
        </div>
      </div>

      <RouteTimeline steps={INBOUND_STEPS} current={INBOUND_STEP[incident.status] ?? 0} tone="primary" />

      <p className="text-sm leading-relaxed text-muted-foreground">
        <span className="font-semibold text-foreground">Prepare: </span>
        {incident.requiredCapabilities.map((capability) => CAPABILITY_LABELS[capability]).join(', ')} ·{' '}
        {incident.patients} patient{incident.patients === 1 ? '' : 's'} · {incident.injuries[0]?.description}
      </p>

      <footer className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
        {arrival ? (
          <Button variant="success" size="lg" onClick={() => onConfirmArrival(incident.id)}>
            <Ambulance aria-hidden />
            Confirm ambulance arrival
          </Button>
        ) : handover ? (
          <Button variant="success" size="lg" onClick={() => onConfirmHandover(incident.id)}>
            <ClipboardCheck aria-hidden />
            Confirm patient handover
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">
            {WAITING_HINT[incident.status] ?? 'Waiting for the next update.'} Arrival confirmation unlocks once the unit
            departs for your hospital.
          </p>
        )}
      </footer>
    </article>
  )
}
