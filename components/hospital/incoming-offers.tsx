'use client'

import { Check, Clock, MapPin, Users, X } from 'lucide-react'
import { useState } from 'react'
import { EmptyState, Panel, ToneBadge } from '@/components/dispatcher/panel'
import { StatusBadge } from '@/components/resq/status-badge'
import { Button } from '@/components/ui/button'
import { formatClock, formatCountdown, formatElapsed } from '@/lib/dispatch/format'
import { OFFER_VIEW_META, type HospitalOfferEntry } from '@/lib/dispatch/hospital'
import { CAPABILITY_LABELS, type Hospital } from '@/lib/dispatch/types'
import { DECLINE_REASONS } from '@/lib/dispatch/workflow'
import { cn } from '@/lib/utils'

export type ResponseNotice = { tone: 'success' | 'emergency' | 'warning' | 'info'; title: string; message: string }

const noticeClass = {
  success: 'border-success/40 bg-success-subtle text-success-strong',
  emergency: 'border-emergency/50 bg-emergency-subtle text-emergency-strong',
  warning: 'border-warning/50 bg-warning-subtle text-warning-strong',
  info: 'border-info/40 bg-info-subtle text-info-strong',
} as const

type IncomingOffersProps = {
  hospital: Hospital
  entries: HospitalOfferEntry[]
  now: number
  notice: ResponseNotice | null
  onDismissNotice: () => void
  onAccept: (entry: HospitalOfferEntry) => void
  onDecline: (entry: HospitalOfferEntry, reason: string) => void
}

export function IncomingOffers({ hospital, entries, now, notice, onDismissNotice, onAccept, onDecline }: IncomingOffersProps) {
  const pending = entries.filter((entry) => entry.view === 'pending')
  const history = entries.filter((entry) => entry.view !== 'pending')

  return (
    <Panel
      id="offers"
      title="Incoming destination offers"
      eyebrow={pending.length > 0 ? `${pending.length} awaiting response` : 'No open offers'}
    >
      <div aria-live="polite" className="empty:hidden">
        {notice ? (
          <div role="status" className={cn('flex items-start justify-between gap-3 rounded-md border p-3', noticeClass[notice.tone])}>
            <div className="flex flex-col gap-0.5">
              <p className="text-sm font-bold">{notice.title}</p>
              <p className="text-sm leading-relaxed">{notice.message}</p>
            </div>
            <Button variant="ghost" size="icon-sm" onClick={onDismissNotice} aria-label="Dismiss message">
              <X aria-hidden />
            </Button>
          </div>
        ) : null}
      </div>

      {pending.length === 0 ? (
        <EmptyState title="No offers waiting">
          New requests from dispatch appear here with a response countdown. Offers addressed to other hospitals are never
          shown.
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-4">
          {pending.map((entry) => (
            <li key={entry.offer.id}>
              <PendingOfferCard entry={entry} hospital={hospital} now={now} onAccept={onAccept} onDecline={onDecline} />
            </li>
          ))}
        </ul>
      )}

      <section aria-labelledby="offer-history-heading" className="flex flex-col gap-2">
        <h3 id="offer-history-heading" className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
          Offer history
        </h3>
        {history.length === 0 ? (
          <p className="text-sm text-muted-foreground">No closed offers yet this shift.</p>
        ) : (
          <ol className="flex flex-col divide-y divide-border rounded-md border border-border">
            {history.map(({ incident, offer, view, placedWith }) => {
              const meta = OFFER_VIEW_META[view]
              return (
                <li key={offer.id} className="flex flex-wrap items-start justify-between gap-2 p-3">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-sm font-semibold">
                      <span className="font-mono text-xs">{incident.id}</span> · {incident.title}
                    </span>
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                      Sent {formatClock(offer.sentAt)}
                      {offer.respondedAt ? ` · closed ${formatClock(offer.respondedAt)}` : ''}
                    </span>
                    <span className="text-sm leading-relaxed text-muted-foreground">
                      {meta.description}
                      {offer.reason && view !== 'superseded' && view !== 'timed_out' ? ` Reason: ${offer.reason}.` : ''}
                      {placedWith ? ` Placed with ${placedWith.name}.` : ''}
                    </span>
                  </div>
                  <ToneBadge tone={meta.tone}>{meta.label}</ToneBadge>
                </li>
              )
            })}
          </ol>
        )}
      </section>
    </Panel>
  )
}

type PendingOfferCardProps = {
  entry: HospitalOfferEntry
  hospital: Hospital
  now: number
  onAccept: (entry: HospitalOfferEntry) => void
  onDecline: (entry: HospitalOfferEntry, reason: string) => void
}

function PendingOfferCard({ entry, hospital, now, onAccept, onDecline }: PendingOfferCardProps) {
  const { incident, offer } = entry
  const [declining, setDeclining] = useState(false)
  const [reason, setReason] = useState<string>(DECLINE_REASONS[0])

  const remaining = Math.max(0, (offer.expiresAt - now) / 1000)
  const windowSec = Math.max(1, (offer.expiresAt - offer.sentAt) / 1000)
  const percent = Math.min(100, (remaining / windowSec) * 100)
  const urgent = remaining <= 20
  const critical = incident.severity === 'critical'
  const titleId = `${offer.id}-title`

  return (
    <article
      aria-labelledby={titleId}
      className={cn(
        'flex flex-col gap-4 rounded-lg border bg-card p-4',
        critical ? 'border-emergency/50 shadow-emergency' : 'border-warning/60',
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2 font-mono text-xs font-medium tracking-wider text-muted-foreground uppercase">
            {incident.id} · rank #{offer.rank} · score {offer.score}
            {offer.automatic ? <ToneBadge tone="info">Auto fallback</ToneBadge> : null}
          </span>
          <h3 id={titleId} className="text-base font-bold text-pretty">
            {incident.title}
          </h3>
        </div>
        <StatusBadge severity={incident.severity} solid={critical} />
      </header>

      <div className="flex flex-col gap-2" role="timer" aria-label={`Response window, ${Math.round(remaining)} seconds remaining`}>
        <div className="flex items-baseline justify-between gap-2">
          <span className="flex items-center gap-1.5 text-sm font-semibold text-muted-foreground">
            <Clock className="size-4" aria-hidden />
            Respond within
          </span>
          <span
            className={cn(
              'font-mono text-3xl font-semibold tabular-nums',
              urgent ? 'text-emergency-strong' : 'text-warning-strong',
            )}
          >
            {formatCountdown(remaining)}
          </span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div
            className={cn('h-full rounded-full transition-[width] duration-1000 ease-linear', urgent ? 'bg-emergency' : 'bg-warning')}
            style={{ width: `${percent}%` }}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          If the window closes, the offer times out and automatic fallback sends the patient to the next hospital.
        </p>
      </div>

      <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
        <div className="flex items-center gap-2">
          <dt>
            <MapPin className="size-4 text-muted-foreground" aria-hidden />
            <span className="sr-only">Location</span>
          </dt>
          <dd className="truncate">{incident.address}</dd>
        </div>
        <div className="flex items-center gap-2">
          <dt>
            <Users className="size-4 text-muted-foreground" aria-hidden />
            <span className="sr-only">Patients</span>
          </dt>
          <dd>
            {incident.patients} patient{incident.patients === 1 ? '' : 's'}
          </dd>
        </div>
        <div className="flex items-center gap-2">
          <dt>
            <Clock className="size-4 text-muted-foreground" aria-hidden />
            <span className="sr-only">Reported</span>
          </dt>
          <dd className="font-mono text-xs tabular-nums">Reported {formatElapsed(incident.reportedAt, now)}</dd>
        </div>
      </dl>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <section aria-labelledby={`${offer.id}-injuries`} className="flex flex-col gap-2">
          <h4 id={`${offer.id}-injuries`} className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
            Reported injuries
          </h4>
          <ul className="flex flex-col gap-1.5">
            {incident.injuries.map((injury) => (
              <li key={`${injury.area}-${injury.description}`} className="flex items-start gap-2 text-sm leading-relaxed">
                <span
                  aria-hidden
                  className={cn(
                    'mt-2 size-2 shrink-0 rounded-full',
                    injury.severity === 'critical' ? 'bg-emergency' : injury.severity === 'serious' ? 'bg-warning' : 'bg-neutral',
                  )}
                />
                <span>
                  <span className="font-semibold">{injury.area}:</span> {injury.description}
                  <span className="sr-only"> ({injury.severity})</span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby={`${offer.id}-caps`} className="flex flex-col gap-2">
          <h4 id={`${offer.id}-caps`} className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
            Required capabilities
          </h4>
          <ul className="flex flex-wrap gap-1.5">
            {incident.requiredCapabilities.map((capability) => {
              const has = hospital.capabilities.includes(capability)
              return (
                <li key={capability}>
                  <ToneBadge tone={has ? 'success' : 'emergency'}>
                    {has ? <Check aria-hidden /> : <X aria-hidden />}
                    {CAPABILITY_LABELS[capability]}
                    <span className="sr-only">{has ? ' (available here)' : ' (not available here)'}</span>
                  </ToneBadge>
                </li>
              )
            })}
          </ul>
          <p className="text-sm leading-relaxed text-muted-foreground">{incident.details}</p>
        </section>
      </div>

      {declining ? (
        <fieldset className="flex flex-col gap-3 rounded-md border border-border p-3">
          <legend className="px-1 text-sm font-semibold">Reason for declining</legend>
          <div className="flex flex-wrap gap-2">
            {DECLINE_REASONS.map((item) => (
              <Button
                key={item}
                type="button"
                size="sm"
                variant={reason === item ? 'secondary' : 'outline'}
                aria-pressed={reason === item}
                onClick={() => setReason(item)}
              >
                {item}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="emergency" onClick={() => onDecline(entry, reason)}>
              <X aria-hidden />
              Confirm decline
            </Button>
            <Button variant="ghost" onClick={() => setDeclining(false)}>
              Cancel
            </Button>
          </div>
        </fieldset>
      ) : (
        <footer className="flex flex-wrap gap-2 border-t border-border pt-4">
          <Button variant="success" size="lg" onClick={() => onAccept(entry)}>
            <Check aria-hidden />
            Accept patient
          </Button>
          <Button variant="outline" size="lg" onClick={() => setDeclining(true)}>
            <X aria-hidden />
            Decline
          </Button>
        </footer>
      )}
    </article>
  )
}
