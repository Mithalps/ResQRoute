import { ArrowRightLeft, Check, Clock, PhoneForwarded, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { formatClock, formatCountdown } from '@/lib/dispatch/format'
import type { DispatchCommand, Hospital, Incident } from '@/lib/dispatch/types'
import { cn } from '@/lib/utils'
import { OFFER_META } from './hospital-matching'
import { EmptyState, Panel, SimulatedTag, ToneBadge } from './panel'

type AcceptanceMonitorProps = {
  incident: Incident
  incidents: Incident[]
  hospitals: Hospital[]
  now: number
  autoFallback: boolean
  onAutoFallbackChange: (enabled: boolean) => void
  onSelect: (incidentId: string) => void
  onCommand: (command: DispatchCommand) => void
}

export function AcceptanceMonitor({
  incident,
  incidents,
  hospitals,
  now,
  autoFallback,
  onAutoFallbackChange,
  onSelect,
  onCommand,
}: AcceptanceMonitorProps) {
  const hospitalName = (id: string) => hospitals.find((hospital) => hospital.id === id)?.name ?? id
  const pending = incident.offers.find((offer) => offer.status === 'pending')
  const history = [...incident.offers].filter((offer) => offer.status !== 'pending').reverse()
  const otherPending = incidents.filter(
    (item) => item.id !== incident.id && item.offers.some((offer) => offer.status === 'pending'),
  )
  const exhausted =
    incident.status === 'awaiting_acceptance' && !pending && !incident.destinationHospitalId
  const canFallback = !incident.destinationHospitalId && (incident.status === 'awaiting_acceptance' || incident.status === 'verified')

  return (
    <Panel
      id="acceptance"
      title="Acceptance monitoring"
      eyebrow={pending ? 'Response pending' : incident.destinationHospitalId ? 'Destination confirmed' : 'No open offer'}
      actions={
        <div className="flex items-center gap-2">
          <Switch id="auto-fallback" checked={autoFallback} onCheckedChange={(checked) => onAutoFallbackChange(checked)} />
          <Label htmlFor="auto-fallback" className="text-xs font-semibold">
            Automatic fallback
          </Label>
        </div>
      }
    >
      {pending ? (
        <PendingOffer
          hospital={hospitalName(pending.hospitalId)}
          remaining={(pending.expiresAt - now) / 1000}
          windowSec={(pending.expiresAt - pending.sentAt) / 1000}
          rank={pending.rank}
          automatic={pending.automatic}
          onAccept={() => onCommand({ type: 'hospital_response', incidentId: incident.id, offerId: pending.id, response: 'accepted' })}
          onDecline={() => onCommand({ type: 'hospital_response', incidentId: incident.id, offerId: pending.id, response: 'declined' })}
          onExtend={() => onCommand({ type: 'extend_offer', incidentId: incident.id, offerId: pending.id, seconds: 30 })}
        />
      ) : exhausted ? (
        <div role="alert" className="flex flex-col gap-1 rounded-md border border-emergency/50 bg-emergency-subtle p-3 text-emergency-strong">
          <p className="text-sm font-bold">No hospital has accepted</p>
          <p className="text-sm leading-relaxed">
            Every eligible hospital has declined or timed out. Escalate to the duty manager for manual placement.
          </p>
        </div>
      ) : incident.destinationHospitalId ? (
        <EmptyState title={`Accepted by ${hospitalName(incident.destinationHospitalId)}`}>
          The destination is locked. Further offers are disabled for this incident.
        </EmptyState>
      ) : (
        <EmptyState title="No hospital request sent yet">
          {incident.status === 'reported' ? 'Verify the report to start matching.' : 'Send an offer to the top-ranked hospital to begin.'}
        </EmptyState>
      )}

      <section aria-label="Escalation controls" className="flex flex-col gap-2">
        <h3 className="text-xs font-bold tracking-wide text-muted-foreground uppercase">Dispatcher controls</h3>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={!canFallback} onClick={() => onCommand({ type: 'trigger_fallback', incidentId: incident.id })}>
            <ArrowRightLeft aria-hidden />
            Trigger fallback
          </Button>
          <Button
            variant={exhausted ? 'emergency' : 'destructive'}
            size="sm"
            disabled={incident.escalated || incident.status === 'closed'}
            onClick={() => onCommand({ type: 'escalate', incidentId: incident.id })}
          >
            <PhoneForwarded aria-hidden />
            {incident.escalated ? 'Escalated' : 'Escalate to duty manager'}
          </Button>
        </div>
      </section>

      <section aria-label="Offer and fallback history" className="flex flex-col gap-2">
        <h3 className="text-xs font-bold tracking-wide text-muted-foreground uppercase">Response history</h3>
        {history.length === 0 ? (
          <p className="text-sm text-muted-foreground">No responses recorded yet.</p>
        ) : (
          <ol className="flex flex-col divide-y divide-border rounded-md border border-border">
            {history.map((offer) => {
              const meta = OFFER_META[offer.status]
              return (
                <li key={offer.id} className="flex flex-wrap items-start justify-between gap-2 p-3">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-sm font-semibold">{hospitalName(offer.hospitalId)}</span>
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                      Rank #{offer.rank} · sent {formatClock(offer.sentAt)}
                      {offer.respondedAt ? ` · ${Math.round((offer.respondedAt - offer.sentAt) / 1000)}s` : ''}
                    </span>
                    {offer.reason ? <span className="text-sm text-muted-foreground">{offer.reason}</span> : null}
                  </div>
                  <span className="flex flex-wrap gap-1.5">
                    {offer.automatic ? <ToneBadge tone="info">Auto fallback</ToneBadge> : null}
                    <ToneBadge tone={meta.tone}>{meta.label}</ToneBadge>
                  </span>
                </li>
              )
            })}
          </ol>
        )}
      </section>

      {otherPending.length > 0 ? (
        <section aria-label="Other pending hospital requests" className="flex flex-col gap-2">
          <h3 className="text-xs font-bold tracking-wide text-muted-foreground uppercase">Other pending requests</h3>
          <ul className="flex flex-col gap-1.5">
            {otherPending.map((item) => {
              const offer = item.offers.find((entry) => entry.status === 'pending')
              if (!offer) return null
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(item.id)}
                    className="flex w-full items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-left text-sm hover:bg-muted"
                  >
                    <span className="truncate">
                      <span className="font-mono text-xs">{item.id}</span> · {hospitalName(offer.hospitalId)}
                    </span>
                    <span className="font-mono text-xs font-semibold text-warning-strong tabular-nums">
                      {formatCountdown((offer.expiresAt - now) / 1000)}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}
    </Panel>
  )
}

type PendingOfferProps = {
  hospital: string
  remaining: number
  windowSec: number
  rank: number
  automatic: boolean
  onAccept: () => void
  onDecline: () => void
  onExtend: () => void
}

function PendingOffer({ hospital, remaining, windowSec, rank, automatic, onAccept, onDecline, onExtend }: PendingOfferProps) {
  const percent = Math.max(0, Math.min(100, (remaining / windowSec) * 100))
  const urgent = remaining <= 20

  return (
    <div className={cn('flex flex-col gap-3 rounded-md border p-3', urgent ? 'border-emergency/50 bg-emergency-subtle/50' : 'border-warning/50 bg-warning-subtle/50')}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-xs font-semibold text-muted-foreground">
            Awaiting response · rank #{rank}
            {automatic ? ' · auto fallback' : ''}
          </span>
          <span className="text-sm font-bold">{hospital}</span>
        </div>
        <div className="flex flex-col items-end" role="timer" aria-live="off" aria-label="Time left to respond">
          <span className={cn('inline-flex items-center gap-1 font-mono text-2xl font-semibold tabular-nums', urgent ? 'text-emergency-strong' : 'text-warning-strong')}>
            <Clock className="size-4" aria-hidden />
            {formatCountdown(remaining)}
          </span>
        </div>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label="Response window remaining"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percent)}
      >
        <div className={cn('h-full transition-[width] duration-1000 ease-linear', urgent ? 'bg-emergency' : 'bg-warning')} style={{ width: `${percent}%` }} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <SimulatedTag label="Simulate hospital" />
        <Button size="sm" variant="success" onClick={onAccept}>
          <Check aria-hidden />
          Accept
        </Button>
        <Button size="sm" variant="destructive" onClick={onDecline}>
          <X aria-hidden />
          Decline
        </Button>
        <Button size="sm" variant="ghost" onClick={onExtend}>
          <Plus aria-hidden />
          30s
          <span className="sr-only"> to response window</span>
        </Button>
      </div>
    </div>
  )
}
