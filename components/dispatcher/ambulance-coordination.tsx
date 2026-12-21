import { Ambulance as AmbulanceIcon, CircleCheck, Hospital as HospitalIcon } from 'lucide-react'
import { RouteTimeline } from '@/components/resq/route-timeline'
import { Button } from '@/components/ui/button'
import { formatClock } from '@/lib/dispatch/format'
import { rankAmbulances, travelMinutes } from '@/lib/dispatch/matching'
import type { Ambulance, DispatchCommand, Hospital, Incident } from '@/lib/dispatch/types'
import { AMBULANCE_STATUS_META, nextAction } from '@/lib/dispatch/workflow'
import { EmptyState, Panel, ToneBadge } from './panel'

const JOURNEY_STEPS = [{ label: 'Assigned' }, { label: 'To scene' }, { label: 'On scene' }, { label: 'To hospital' }, { label: 'Arrived' }]

const JOURNEY_INDEX: Partial<Record<Incident['status'], number>> = {
  ambulance_assigned: 0,
  en_route_scene: 1,
  on_scene: 2,
  transporting: 3,
  arrived: 4,
  closed: 5,
}

type AmbulanceCoordinationProps = {
  incident: Incident
  ambulances: Ambulance[]
  hospitals: Hospital[]
  onCommand: (command: DispatchCommand) => void
}

export function AmbulanceCoordination({ incident, ambulances, hospitals, onCommand }: AmbulanceCoordinationProps) {
  const unit = ambulances.find((ambulance) => ambulance.id === incident.ambulanceId)
  const destination = hospitals.find((hospital) => hospital.id === incident.destinationHospitalId)
  const action = nextAction(incident)
  const canAssign = incident.status === 'destination_confirmed'
  const candidates = rankAmbulances(incident, ambulances).slice(0, 4)

  const eta = unit
    ? incident.status === 'ambulance_assigned' || incident.status === 'en_route_scene'
      ? { label: 'ETA to scene', minutes: travelMinutes(unit.position, incident.position) }
      : incident.status === 'transporting' && destination
        ? { label: 'ETA to hospital', minutes: travelMinutes(unit.position, destination.position) }
        : null
    : null

  return (
    <Panel id="coordination" title="Ambulance coordination" eyebrow={unit ? unit.callSign : 'No unit assigned'}>
      {unit ? (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-border p-3">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-md bg-navy text-navy-foreground">
                <AmbulanceIcon className="size-5" aria-hidden />
              </span>
              <div className="flex flex-col gap-0.5">
                <span className="font-mono text-base font-semibold">
                  {unit.callSign} <span className="font-sans text-xs font-semibold text-muted-foreground">{unit.level}</span>
                </span>
                <span className="text-sm text-muted-foreground">{unit.crew.join(' · ')}</span>
              </div>
            </div>
            <ToneBadge tone={AMBULANCE_STATUS_META[unit.status].tone}>{AMBULANCE_STATUS_META[unit.status].label}</ToneBadge>
          </div>

          <RouteTimeline steps={JOURNEY_STEPS} current={JOURNEY_INDEX[incident.status] ?? 0} />

          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs font-semibold text-muted-foreground">Destination</dt>
              <dd className="flex items-center gap-1.5 font-semibold">
                <HospitalIcon className="size-4 text-muted-foreground" aria-hidden />
                {destination?.name ?? 'Not confirmed'}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs font-semibold text-muted-foreground">{eta?.label ?? 'Arrival'}</dt>
              <dd className="font-mono text-lg font-semibold tabular-nums">
                {eta ? `${eta.minutes} min` : incident.arrivalConfirmedAt ? `${formatClock(incident.arrivalConfirmedAt)} UTC` : '—'}
              </dd>
            </div>
          </dl>

          {incident.arrivalConfirmedAt ? (
            <p className="flex items-center gap-2 rounded-md bg-success-subtle px-3 py-2 text-sm font-semibold text-success-strong">
              <CircleCheck className="size-4" aria-hidden />
              Arrival confirmed at {destination?.shortName} · {formatClock(incident.arrivalConfirmedAt)} UTC
            </p>
          ) : null}

          {action?.kind === 'command' && action.command.type === 'advance_incident' ? (
            <Button variant={action.variant} size="lg" onClick={() => onCommand(action.command)}>
              {action.label}
            </Button>
          ) : null}
        </>
      ) : (
        <>
          {!canAssign ? (
            <EmptyState title="Confirm a destination first">
              A unit can be assigned once a hospital has accepted this incident.
            </EmptyState>
          ) : null}
          <section aria-label="Nearest available units" className="flex flex-col gap-2">
            <h3 className="text-xs font-bold tracking-wide text-muted-foreground uppercase">Nearest available units</h3>
            {candidates.length === 0 ? (
              <p className="text-sm text-emergency-strong">No units available. Request mutual aid.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
                {candidates.map(({ ambulance, etaMinutes }) => (
                  <li key={ambulance.id} className="flex items-center justify-between gap-3 p-3">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="font-mono text-sm font-semibold">
                        {ambulance.callSign} <span className="font-sans text-xs text-muted-foreground">{ambulance.level}</span>
                      </span>
                      <span className="truncate text-xs text-muted-foreground">{ambulance.baseName}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-sm font-semibold tabular-nums">{etaMinutes} min</span>
                      <Button
                        size="sm"
                        disabled={!canAssign}
                        onClick={() => onCommand({ type: 'assign_ambulance', incidentId: incident.id, ambulanceId: ambulance.id })}
                      >
                        Assign
                        <span className="sr-only"> {ambulance.callSign}</span>
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </Panel>
  )
}
