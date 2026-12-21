'use client'

import { useState } from 'react'
import { formatClock } from '@/lib/dispatch/format'
import type { AuditActor, Incident } from '@/lib/dispatch/types'
import { cn } from '@/lib/utils'
import { Panel, ToneBadge } from './panel'

const ACTOR_FILTERS: { id: AuditActor | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'dispatcher', label: 'Dispatcher' },
  { id: 'hospital', label: 'Hospital' },
  { id: 'system', label: 'System' },
  { id: 'ambulance', label: 'Unit' },
]

const ACTOR_LABEL: Record<AuditActor, string> = {
  system: 'System',
  dispatcher: 'Dispatcher',
  hospital: 'Hospital',
  ambulance: 'Unit',
  citizen: 'Citizen',
}

const dotTone = {
  emergency: 'bg-emergency',
  warning: 'bg-warning',
  success: 'bg-success',
  info: 'bg-info',
  neutral: 'bg-neutral',
} as const

export function AuditTimeline({ incident }: { incident: Incident }) {
  const [actor, setActor] = useState<AuditActor | 'all'>('all')
  const events = [...incident.audit]
    .sort((a, b) => a.at - b.at)
    .filter((event) => actor === 'all' || event.actor === actor)

  return (
    <Panel
      id="audit"
      title="Audit timeline"
      eyebrow={`${incident.id} · ${incident.audit.length} events`}
      actions={
        <div role="group" aria-label="Filter by actor" className="flex flex-wrap gap-1 rounded-md bg-muted p-1">
          {ACTOR_FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={actor === item.id}
              onClick={() => setActor(item.id)}
              className="h-7 rounded-sm px-2.5 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-elevation-1"
            >
              {item.label}
            </button>
          ))}
        </div>
      }
    >
      {events.length === 0 ? (
        <p className="text-sm text-muted-foreground">No events for this filter.</p>
      ) : (
        <ol className="flex max-h-96 flex-col overflow-y-auto" aria-live="polite" aria-relevant="additions">
          {events.map((event, index) => (
            <li key={event.id} className="relative flex gap-3 pb-4 last:pb-0">
              {index < events.length - 1 ? (
                <span aria-hidden className="absolute top-4 bottom-0 left-1.25 w-px bg-border" />
              ) : null}
              <span aria-hidden className={cn('relative mt-1.5 size-2.5 shrink-0 rounded-full', dotTone[event.tone])} />
              <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:gap-4">
                <time
                  dateTime={new Date(event.at).toISOString()}
                  className="w-20 shrink-0 font-mono text-xs leading-6 text-muted-foreground tabular-nums"
                >
                  {formatClock(event.at)}
                </time>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <ToneBadge tone="neutral">{ACTOR_LABEL[event.actor]}</ToneBadge>
                    <span className="text-sm font-semibold">{event.action}</span>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {event.actorName}
                    {event.detail ? ` · ${event.detail}` : ''}
                  </span>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  )
}
