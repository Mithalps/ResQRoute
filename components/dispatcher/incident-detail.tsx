import { BadgeCheck, CircleHelp, Clock, Crosshair, MapPin, Radio, ShieldAlert, Users } from 'lucide-react'
import type { ReactNode } from 'react'
import { RouteTimeline } from '@/components/resq/route-timeline'
import { StatusBadge } from '@/components/resq/status-badge'
import { Button } from '@/components/ui/button'
import { formatClock, formatElapsed, formatGps } from '@/lib/dispatch/format'
import { CAPABILITY_LABELS, type DispatchCommand, type Incident } from '@/lib/dispatch/types'
import { STATUS_META, WORKFLOW_STEPS, nextAction, workflowStep } from '@/lib/dispatch/workflow'
import { cn } from '@/lib/utils'
import { Panel, ToneBadge } from './panel'

const injurySeverity = {
  critical: 'critical',
  serious: 'serious',
  minor: 'stable',
} as const

const verificationMeta = {
  verified: { tone: 'success', label: 'Verified', icon: BadgeCheck },
  unverified: { tone: 'warning', label: 'Unverified', icon: CircleHelp },
  disputed: { tone: 'emergency', label: 'Disputed', icon: ShieldAlert },
} as const

type IncidentDetailProps = {
  incident: Incident
  now: number
  onCommand: (command: DispatchCommand) => void
}

export function IncidentDetail({ incident, now, onCommand }: IncidentDetailProps) {
  const meta = STATUS_META[incident.status]
  const action = nextAction(incident)
  const verification = verificationMeta[incident.verification.status]
  const critical = incident.severity === 'critical'

  return (
    <Panel
      id="incident-detail"
      title={incident.title}
      eyebrow={incident.id}
      className={cn(critical && incident.status !== 'closed' && 'border-emergency/50 shadow-emergency')}
      actions={
        <>
          <StatusBadge severity={incident.severity} solid={critical} />
          <ToneBadge tone={meta.tone}>{meta.label}</ToneBadge>
        </>
      }
    >
      <div className="overflow-x-auto pb-1">
        <RouteTimeline
          steps={WORKFLOW_STEPS}
          current={workflowStep(incident.status)}
          tone={critical ? 'emergency' : 'primary'}
          className="min-w-xl"
        />
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-md bg-muted/60 p-3">
        {action?.kind === 'command' ? (
          <Button variant={action.variant} onClick={() => onCommand(action.command)}>
            {action.label}
          </Button>
        ) : null}
        <p className="text-sm text-muted-foreground">
          {action?.kind === 'hint'
            ? action.label
            : action
              ? 'Next step in the incident workflow.'
              : 'Incident closed. No further action required.'}
        </p>
      </div>

      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        <Fact icon={Crosshair} label="GPS location">
          <span className="font-mono tabular-nums">{formatGps(incident.gps)}</span>
        </Fact>
        <Fact icon={MapPin} label="Address">
          {incident.address}
        </Fact>
        <Fact icon={Clock} label="Reported">
          <span className="font-mono tabular-nums">{formatClock(incident.reportedAt)} UTC</span>
          <span className="text-muted-foreground"> · {formatElapsed(incident.reportedAt, now)}</span>
        </Fact>
        <Fact icon={Radio} label="Source">
          {incident.source}
          <span className="text-muted-foreground"> · {incident.reporter}</span>
        </Fact>
        <Fact icon={Users} label="Patients">
          <span className="font-mono tabular-nums">{incident.patients}</span>
        </Fact>
      </dl>

      <section aria-label="Verification" className="flex flex-col gap-2 rounded-md border border-border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold">Verification</h3>
          <ToneBadge tone={verification.tone}>
            <verification.icon aria-hidden />
            {verification.label}
          </ToneBadge>
        </div>
        <p className="text-sm leading-relaxed">
          <span className="font-semibold">{incident.verification.method}.</span>{' '}
          <span className="text-muted-foreground">{incident.verification.notes}</span>
        </p>
        {incident.verification.checkedAt ? (
          <p className="font-mono text-xs text-muted-foreground tabular-nums">
            Checked {formatClock(incident.verification.checkedAt)} UTC
          </p>
        ) : null}
      </section>

      <section aria-label="Reported injuries" className="flex flex-col gap-2">
        <h3 className="text-sm font-bold">Reported injuries</h3>
        <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
          {incident.injuries.map((injury) => (
            <li key={`${injury.area}-${injury.description}`} className="flex items-start justify-between gap-3 p-3">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-sm font-semibold">{injury.area}</span>
                <span className="text-sm leading-relaxed text-muted-foreground">{injury.description}</span>
              </div>
              <StatusBadge
                severity={injurySeverity[injury.severity]}
                label={injury.severity === 'minor' ? 'Minor' : undefined}
              />
            </li>
          ))}
        </ul>
        <p className="text-sm leading-relaxed text-muted-foreground">{incident.details}</p>
      </section>

      <section aria-label="Required clinical capabilities" className="flex flex-col gap-2">
        <h3 className="text-sm font-bold">Required clinical capabilities</h3>
        <ul className="flex flex-wrap gap-2">
          {incident.requiredCapabilities.map((capability) => (
            <li key={capability}>
              <ToneBadge tone="info">{CAPABILITY_LABELS[capability]}</ToneBadge>
            </li>
          ))}
        </ul>
      </section>
    </Panel>
  )
}

function Fact({
  icon: Icon,
  label,
  children,
}: {
  icon: typeof Clock
  label: string
  children: ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
        <Icon className="size-3.5" aria-hidden />
        {label}
      </dt>
      <dd className="leading-relaxed">{children}</dd>
    </div>
  )
}
