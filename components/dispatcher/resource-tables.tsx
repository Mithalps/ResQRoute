import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { travelMinutes } from '@/lib/dispatch/matching'
import type { Ambulance, Hospital, Incident } from '@/lib/dispatch/types'
import { AMBULANCE_STATUS_META } from '@/lib/dispatch/workflow'
import { cn } from '@/lib/utils'
import { Panel, SimulatedTag, ToneBadge } from './panel'

const hospitalStatus = {
  open: { label: 'Open', tone: 'success' },
  limited: { label: 'Limited', tone: 'warning' },
  diversion: { label: 'Diversion', tone: 'emergency' },
} as const

export function HospitalNetwork({ hospitals, incidents }: { hospitals: Hospital[]; incidents: Incident[] }) {
  return (
    <Panel id="hospitals" title="Hospital network" eyebrow={`${hospitals.length} facilities`} bodyClassName="p-0" actions={<SimulatedTag />}>
      <div className="overflow-x-auto">
        <Table className="min-w-140">
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Hospital</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">ED</TableHead>
              <TableHead className="text-right">ICU</TableHead>
              <TableHead className="pr-4 text-right">Inbound</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {hospitals.map((hospital) => {
              const inbound = incidents.filter(
                (incident) => incident.destinationHospitalId === hospital.id && incident.status !== 'closed',
              ).length
              const status = hospitalStatus[hospital.status]
              return (
                <TableRow key={hospital.id}>
                  <TableCell className="pl-4">
                    <span className="flex flex-col">
                      <span className="font-semibold">{hospital.name}</span>
                      <span className="text-xs text-muted-foreground">{hospital.address}</span>
                    </span>
                  </TableCell>
                  <TableCell>
                    <ToneBadge tone={status.tone}>{status.label}</ToneBadge>
                  </TableCell>
                  <BedCell available={hospital.edBeds.available} total={hospital.edBeds.total} />
                  <BedCell available={hospital.icuBeds.available} total={hospital.icuBeds.total} />
                  <TableCell className="pr-4 text-right font-mono font-semibold tabular-nums">{inbound}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </Panel>
  )
}

function BedCell({ available, total }: { available: number; total: number }) {
  return (
    <TableCell
      className={cn('text-right font-mono tabular-nums', available === 0 ? 'font-semibold text-emergency-strong' : available <= 2 && 'text-warning-strong')}
    >
      {available}
      <span className="text-muted-foreground">/{total}</span>
    </TableCell>
  )
}

export function FleetTable({ ambulances, incidents }: { ambulances: Ambulance[]; incidents: Incident[] }) {
  return (
    <Panel id="ambulances" title="Ambulances" eyebrow={`${ambulances.length} units`} bodyClassName="p-0" actions={<SimulatedTag />}>
      <div className="overflow-x-auto">
        <Table className="min-w-140">
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Unit</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Assignment</TableHead>
              <TableHead className="pr-4 text-right">ETA</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ambulances.map((ambulance) => {
              const incident = incidents.find((item) => item.id === ambulance.incidentId)
              const meta = AMBULANCE_STATUS_META[ambulance.status]
              const eta =
                incident && (ambulance.status === 'assigned' || ambulance.status === 'en_route_scene')
                  ? `${travelMinutes(ambulance.position, incident.position)} min`
                  : '—'
              return (
                <TableRow key={ambulance.id}>
                  <TableCell className="pl-4">
                    <span className="flex flex-col">
                      <span className="font-mono font-semibold">
                        {ambulance.callSign} <span className="font-sans text-xs text-muted-foreground">{ambulance.level}</span>
                      </span>
                      <span className="text-xs text-muted-foreground">{ambulance.baseName}</span>
                    </span>
                  </TableCell>
                  <TableCell>
                    <ToneBadge tone={meta.tone}>{meta.label}</ToneBadge>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{incident?.id ?? '—'}</TableCell>
                  <TableCell className="pr-4 text-right font-mono tabular-nums">{eta}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </Panel>
  )
}
