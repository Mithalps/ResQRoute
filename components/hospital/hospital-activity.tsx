import { EmptyState, Panel } from '@/components/dispatcher/panel'
import { formatClock } from '@/lib/dispatch/format'
import type { HospitalActivity as ActivityEvent } from '@/lib/dispatch/hospital'
import { cn } from '@/lib/utils'

const toneDot = {
  emergency: 'bg-emergency',
  warning: 'bg-warning',
  success: 'bg-success',
  info: 'bg-info',
  neutral: 'bg-neutral',
} as const

const ACTOR_LABEL = {
  system: 'System',
  dispatcher: 'Dispatch',
  hospital: 'Hospital',
  ambulance: 'Unit',
  citizen: 'Citizen',
} as const

export function HospitalActivity({ events }: { events: ActivityEvent[] }) {
  return (
    <Panel id="activity" title="Activity and audit history" eyebrow={`${events.length} events · this hospital only`}>
      {events.length === 0 ? (
        <EmptyState title="No activity yet">Offers, responses, arrivals and handovers will be logged here.</EmptyState>
      ) : (
        <ol className="flex max-h-128 flex-col overflow-y-auto pr-1">
          {events.map((event) => (
            <li key={`${event.incidentId}-${event.id}`} className="flex gap-3 border-b border-border py-2.5 last:border-b-0">
              <span aria-hidden className={cn('mt-1.5 size-2 shrink-0 rounded-full', toneDot[event.tone])} />
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {formatClock(event.at)} · {event.incidentId} · {ACTOR_LABEL[event.actor]}: {event.actorName}
                </span>
                <span className="text-sm font-semibold">{event.action}</span>
                {event.detail ? <span className="text-sm leading-relaxed text-muted-foreground">{event.detail}</span> : null}
              </div>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  )
}
