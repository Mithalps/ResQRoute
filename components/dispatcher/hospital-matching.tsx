import { Check, Minus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { SCORE_WEIGHTS, type HospitalRanking } from '@/lib/dispatch/matching'
import { CAPABILITY_LABELS, type DispatchCommand, type Incident, type OfferStatus } from '@/lib/dispatch/types'
import { cn } from '@/lib/utils'
import { Panel, SimulatedTag, ToneBadge, type Tone } from './panel'

const SEGMENTS = [
  { key: 'capability', label: 'Capability', className: 'bg-chart-2' },
  { key: 'travel', label: 'Travel', className: 'bg-chart-1' },
  { key: 'capacity', label: 'Capacity', className: 'bg-chart-3' },
  { key: 'status', label: 'Status', className: 'bg-chart-4' },
] as const

export const OFFER_META: Record<OfferStatus, { label: string; tone: Tone }> = {
  pending: { label: 'Pending', tone: 'warning' },
  accepted: { label: 'Accepted', tone: 'success' },
  declined: { label: 'Declined', tone: 'emergency' },
  expired: { label: 'Expired', tone: 'neutral' },
  withdrawn: { label: 'Withdrawn', tone: 'neutral' },
}

const hospitalStatusTone = { open: 'success', limited: 'warning', diversion: 'emergency' } as const

type HospitalMatchingProps = {
  incident: Incident
  rankings: HospitalRanking[]
  onCommand: (command: DispatchCommand) => void
}

export function HospitalMatching({ incident, rankings, onCommand }: HospitalMatchingProps) {
  const hasOpenOffer = incident.offers.some((offer) => offer.status === 'pending' || offer.status === 'accepted')
  const canOffer = !hasOpenOffer && (incident.status === 'verified' || incident.status === 'awaiting_acceptance')
  const eligibleCount = rankings.filter((entry) => entry.eligible).length

  return (
    <Panel
      id="matching"
      title="Hospital matching"
      eyebrow={`${eligibleCount} eligible of ${rankings.length}`}
      bodyClassName="gap-3 p-0"
      actions={<SimulatedTag label="Simulated availability" />}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 pt-3 text-xs text-muted-foreground">
        <span className="font-semibold text-foreground">Score out of 100:</span>
        {SEGMENTS.map((segment) => (
          <span key={segment.key} className="inline-flex items-center gap-1.5">
            <span aria-hidden className={cn('size-2.5 rounded-sm', segment.className)} />
            {segment.label} {SCORE_WEIGHTS[segment.key]}
          </span>
        ))}
      </div>

      {incident.status === 'reported' ? (
        <p className="mx-4 rounded-md bg-warning-subtle px-3 py-2 text-sm text-warning-strong">
          Verify the report before sending hospital offers. Rankings are shown for preview.
        </p>
      ) : null}

      <div className="overflow-x-auto">
        <Table className="min-w-200">
          <TableHeader>
            <TableRow>
              <TableHead className="w-12 pl-4">Rank</TableHead>
              <TableHead>Hospital</TableHead>
              <TableHead className="text-right">Travel</TableHead>
              <TableHead>Capabilities</TableHead>
              <TableHead>Availability</TableHead>
              <TableHead className="w-44">Score</TableHead>
              <TableHead className="pr-4 text-right">Offer</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rankings.map((entry) => {
              const offer = entry.latestOffer
              const offerMeta = offer ? OFFER_META[offer.status] : null
              const isDestination = incident.destinationHospitalId === entry.hospital.id

              return (
                <TableRow
                  key={entry.hospital.id}
                  className={cn(!entry.eligible && 'text-muted-foreground', isDestination && 'bg-success-subtle/60')}
                >
                  <TableCell className="pl-4 font-mono font-semibold tabular-nums">
                    {entry.rank ? `#${entry.rank}` : <span aria-label="Not ranked">—</span>}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col gap-1">
                      <span className={cn('font-semibold', entry.eligible && 'text-foreground')}>{entry.hospital.name}</span>
                      <span className="flex flex-wrap items-center gap-1.5">
                        <ToneBadge tone={hospitalStatusTone[entry.hospital.status]}>
                          {entry.hospital.status === 'open'
                            ? 'Open'
                            : entry.hospital.status === 'limited'
                              ? 'Limited'
                              : 'Diversion'}
                        </ToneBadge>
                        {entry.ineligibleReason ? <span className="text-xs">{entry.ineligibleReason}</span> : null}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="text-right font-mono font-semibold tabular-nums">
                    {entry.travelMinutes}
                    <span className="font-sans text-xs font-normal text-muted-foreground"> min</span>
                  </TableCell>
                  <TableCell>
                    <ul className="flex max-w-60 flex-wrap gap-x-3 gap-y-1 text-xs">
                      {incident.requiredCapabilities.map((capability) => {
                        const has = entry.matched.includes(capability)
                        return (
                          <li
                            key={capability}
                            className={cn('inline-flex items-center gap-1', has ? 'text-success-strong' : 'text-emergency-strong')}
                          >
                            {has ? <Check className="size-3.5" aria-hidden /> : <Minus className="size-3.5" aria-hidden />}
                            <span className="sr-only">{has ? 'Has' : 'Missing'}</span>
                            {CAPABILITY_LABELS[capability]}
                          </li>
                        )
                      })}
                    </ul>
                  </TableCell>
                  <TableCell>
                    <dl className="grid grid-cols-[auto_auto] gap-x-2 font-mono text-xs tabular-nums">
                      <dt className="font-sans text-muted-foreground">ED</dt>
                      <dd className={cn(entry.hospital.edBeds.available === 0 && 'text-emergency-strong')}>
                        {entry.hospital.edBeds.available}/{entry.hospital.edBeds.total}
                      </dd>
                      <dt className="font-sans text-muted-foreground">ICU</dt>
                      <dd className={cn(entry.hospital.icuBeds.available === 0 && 'text-emergency-strong')}>
                        {entry.hospital.icuBeds.available}/{entry.hospital.icuBeds.total}
                      </dd>
                      <dt className="font-sans text-muted-foreground">Bay</dt>
                      <dd>{entry.hospital.traumaBayOpen ? 'Open' : 'Full'}</dd>
                    </dl>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <div className="flex h-2.5 w-24 overflow-hidden rounded-sm bg-muted" aria-hidden>
                        {SEGMENTS.map((segment) => (
                          <span
                            key={segment.key}
                            className={cn('h-full', segment.className)}
                            style={{ width: `${entry.breakdown[segment.key]}%` }}
                          />
                        ))}
                      </div>
                      <span className="font-mono text-sm font-semibold text-foreground tabular-nums">{entry.total}</span>
                    </div>
                    <span className="mt-1 block font-mono text-xs text-muted-foreground tabular-nums">
                      {entry.breakdown.capability}·{entry.breakdown.travel}·{entry.breakdown.capacity}·{entry.breakdown.status}
                    </span>
                    <span className="sr-only">
                      Capability {entry.breakdown.capability}, travel {entry.breakdown.travel}, capacity{' '}
                      {entry.breakdown.capacity}, status {entry.breakdown.status}
                    </span>
                  </TableCell>
                  <TableCell className="pr-4 text-right">
                    {offerMeta ? (
                      <ToneBadge tone={offerMeta.tone}>
                        {isDestination ? 'Destination' : offerMeta.label}
                      </ToneBadge>
                    ) : entry.eligible ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!canOffer}
                        onClick={() =>
                          onCommand({ type: 'request_hospital', incidentId: incident.id, hospitalId: entry.hospital.id })
                        }
                      >
                        Send offer
                        <span className="sr-only"> to {entry.hospital.name}</span>
                      </Button>
                    ) : (
                      <span className="text-xs">Not eligible</span>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </Panel>
  )
}
