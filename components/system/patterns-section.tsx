'use client'

import { Activity, Ambulance, BedDouble, Clock, Siren, TriangleAlert } from 'lucide-react'
import { IncidentCard } from '@/components/resq/incident-card'
import { MetricTile } from '@/components/resq/metric-tile'
import { RouteTimeline } from '@/components/resq/route-timeline'
import { StatusBadge, type Severity } from '@/components/resq/status-badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Section } from './section'

const units: { id: string; type: string; status: Severity; statusLabel: string; incident: string; eta: string }[] = [
  { id: 'A-14', type: 'ALS', status: 'critical', statusLabel: 'Transporting', incident: 'INC-04817', eta: '04:32' },
  { id: 'A-09', type: 'BLS', status: 'serious', statusLabel: 'On scene', incident: 'INC-04812', eta: '—' },
  { id: 'A-22', type: 'ALS', status: 'info', statusLabel: 'En route', incident: 'INC-04820', eta: '07:15' },
  { id: 'A-03', type: 'BLS', status: 'stable', statusLabel: 'Available', incident: '—', eta: '—' },
  { id: 'A-17', type: 'ALS', status: 'neutral', statusLabel: 'Off duty', incident: '—', eta: '—' },
]

export function PatternsSection() {
  return (
    <Section
      id="patterns"
      eyebrow="06 · Patterns"
      title="Cards, tables, alerts and dialogs"
      description="Shared building blocks for operational surfaces. Critical items get a red border and glow; everything else rests on a flat card with a 1px border."
    >
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricTile label="Active incidents" value="12" icon={Siren} status="emergency" trend={{ direction: 'up', text: '+3 in 15 min', tone: 'emergency' }} />
        <MetricTile label="Avg. response" value="7:42" unit="min" icon={Clock} trend={{ direction: 'down', text: '−0:48 vs. target', tone: 'success' }} />
        <MetricTile label="Units available" value="9" unit="/ 24" icon={Ambulance} status="warning" />
        <MetricTile label="ICU beds free" value="4" icon={BedDouble} trend={{ direction: 'down', text: '−2 since 06:00', tone: 'neutral' }} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <IncidentCard
          incidentId="INC-04817"
          title="Two-vehicle collision, driver trapped"
          severity="critical"
          location="Ring Road Exit 4"
          unit="A-14"
          eta="04:32"
          stage={4}
          actions={
            <>
              <Button size="sm">Open incident</Button>
              <Button size="sm" variant="outline">
                Message hospital
              </Button>
            </>
          }
        />
        <div className="flex flex-col gap-4">
          <IncidentCard
            incidentId="INC-04820"
            title="Motorcycle fall, conscious rider"
            severity="serious"
            location="Harbour St & 9th"
            unit="A-22"
            eta="07:15"
            stage={2}
          />
          <Alert className="border-warning/50 bg-warning-subtle text-warning-strong">
            <TriangleAlert aria-hidden />
            <AlertTitle>{"St. Mary's ED at 92% capacity"}</AlertTitle>
            <AlertDescription className="text-foreground">
              New critical patients will be suggested to City Trauma Centre.
            </AlertDescription>
          </Alert>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="overflow-hidden rounded-lg border border-border bg-card shadow-elevation-1 lg:col-span-2">
          <Table>
            <TableCaption className="sr-only">Unit roster with live status</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Unit</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Incident</TableHead>
                <TableHead className="text-right">ETA</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {units.map((u) => (
                <TableRow key={u.id} className={u.status === 'critical' ? 'bg-emergency-subtle/50' : undefined}>
                  <TableCell className="font-mono font-semibold">{u.id}</TableCell>
                  <TableCell className="text-muted-foreground">{u.type}</TableCell>
                  <TableCell>
                    <StatusBadge severity={u.status} label={u.statusLabel} />
                  </TableCell>
                  <TableCell className="font-mono">{u.incident}</TableCell>
                  <TableCell className="text-right font-mono font-semibold tabular-nums">{u.eta}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-5">
          <h3 className="text-sm font-bold">Vertical timeline · handover log</h3>
          <RouteTimeline
            orientation="vertical"
            current={2}
            steps={[
              { label: 'Pre-alert received', time: '14:02', detail: 'ALS crew, suspected pelvic fracture' },
              { label: 'Trauma bay 2 assigned', time: '14:04' },
              { label: 'Awaiting arrival', time: 'ETA 14:11' },
              { label: 'Handover signed' },
            ]}
          />
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="text-lg font-bold">Dialogs</h3>
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Confirmation dialogs restate the consequence in the title and name the action on the button. Critical dialogs
          cannot be dismissed by clicking outside.
        </p>
        <div className="flex flex-wrap gap-3">
          <Dialog>
            <DialogTrigger render={<Button variant="outline" />}>Confirm dispatch dialog</DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Dispatch A-14 to INC-04817?</DialogTitle>
                <DialogDescription>
                  The crew will be notified immediately and the citizen will see the unit and ETA.
                </DialogDescription>
              </DialogHeader>
              <dl className="grid grid-cols-2 gap-3 rounded-md bg-muted p-3 text-sm">
                <dt className="text-muted-foreground">Distance</dt>
                <dd className="text-right font-mono font-semibold">3.4 km</dd>
                <dt className="text-muted-foreground">ETA to scene</dt>
                <dd className="text-right font-mono font-semibold">04:32</dd>
              </dl>
              <DialogFooter>
                <DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
                <DialogClose render={<Button />}>Dispatch A-14</DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Dialog disablePointerDismissal>
            <DialogTrigger render={<Button variant="emergency" />}>
              <Activity aria-hidden />
              Critical alert dialog
            </DialogTrigger>
            <DialogContent showCloseButton={false} className="border-t-4 border-t-emergency">
              <DialogHeader>
                <StatusBadge severity="critical" solid label="Trauma alert" />
                <DialogTitle>Declare trauma alert for INC-04817?</DialogTitle>
                <DialogDescription>
                  {"St. Mary's trauma team will be paged and bay 2 held. This cannot be undone from this screen."}
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose render={<Button variant="outline" />}>Go back</DialogClose>
                <DialogClose render={<Button variant="emergency" />}>Declare trauma alert</DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>
    </Section>
  )
}
