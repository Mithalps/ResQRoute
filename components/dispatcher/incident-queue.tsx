'use client'

import { Timer } from 'lucide-react'
import { useState } from 'react'
import { StatusBadge } from '@/components/resq/status-badge'
import { formatCountdown, formatElapsed } from '@/lib/dispatch/format'
import type { Incident } from '@/lib/dispatch/types'
import { STATUS_META, bySeverityThenAge } from '@/lib/dispatch/workflow'
import { cn } from '@/lib/utils'
import { Panel, ToneBadge } from './panel'

type Filter = 'all' | 'action' | 'critical'

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'action', label: 'Needs action' },
  { id: 'critical', label: 'Critical' },
]

const NEEDS_ACTION = new Set(['reported', 'verified', 'awaiting_acceptance', 'destination_confirmed', 'arrived'])

type IncidentQueueProps = {
  incidents: Incident[]
  selectedId: string
  now: number
  onSelect: (incidentId: string) => void
  className?: string
}

export function IncidentQueue({ incidents, selectedId, now, onSelect, className }: IncidentQueueProps) {
  const [filter, setFilter] = useState<Filter>('all')

  const sorted = [...incidents].sort(bySeverityThenAge).filter((incident) => {
    if (filter === 'critical') return incident.severity === 'critical' && incident.status !== 'closed'
    if (filter === 'action') return NEEDS_ACTION.has(incident.status)
    return true
  })

  return (
    <Panel
      id="incidents"
      title="Active incidents"
      eyebrow={`${incidents.filter((incident) => incident.status !== 'closed').length} open`}
      className={className}
      bodyClassName="gap-3 p-3"
      actions={
        <div role="group" aria-label="Filter incidents" className="flex gap-1 rounded-md bg-muted p-1">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
              className="h-7 rounded-sm px-2.5 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-elevation-1"
            >
              {item.label}
            </button>
          ))}
        </div>
      }
    >
      {sorted.length === 0 ? (
        <p className="px-1 py-6 text-center text-sm text-muted-foreground">No incidents match this filter.</p>
      ) : (
        <ul className="flex max-h-128 flex-col gap-2 overflow-y-auto pr-1">
          {sorted.map((incident) => {
            const isSelected = incident.id === selectedId
            const pending = incident.offers.find((offer) => offer.status === 'pending')
            const remaining = pending ? (pending.expiresAt - now) / 1000 : 0
            const meta = STATUS_META[incident.status]

            return (
              <li key={incident.id}>
                <button
                  type="button"
                  onClick={() => onSelect(incident.id)}
                  aria-current={isSelected ? 'true' : undefined}
                  className={cn(
                    'flex w-full flex-col gap-2 rounded-md border bg-card p-3 text-left transition-colors outline-none hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                    isSelected ? 'border-primary shadow-[inset_3px_0_0_var(--primary)]' : 'border-border',
                    incident.severity === 'critical' && !isSelected && incident.status !== 'closed' && 'border-emergency/50',
                    incident.status === 'closed' && 'opacity-70',
                  )}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-medium tracking-wider text-muted-foreground uppercase">
                      {incident.id}
                    </span>
                    <StatusBadge severity={incident.severity} solid={incident.severity === 'critical'} />
                  </span>
                  <span className="text-sm leading-snug font-semibold text-pretty">{incident.title}</span>
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <ToneBadge tone={meta.tone}>{meta.label}</ToneBadge>
                    {pending ? (
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums',
                          remaining <= 20 ? 'text-emergency-strong' : 'text-warning-strong',
                        )}
                      >
                        <Timer className="size-3.5" aria-hidden />
                        <span className="sr-only">Hospital response due in</span>
                        {formatCountdown(remaining)}
                      </span>
                    ) : (
                      <span className="font-mono text-xs text-muted-foreground tabular-nums">
                        {formatElapsed(incident.reportedAt, now)}
                      </span>
                    )}
                  </span>
                  {incident.escalated ? (
                    <span className="text-xs font-semibold text-emergency-strong">Escalated to duty manager</span>
                  ) : null}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}
