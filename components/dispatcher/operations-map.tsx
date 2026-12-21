'use client'

import { Ambulance as AmbulanceIcon, Cross, MapPin } from 'lucide-react'
import { useState } from 'react'
import { cn } from '@/lib/utils'
import type { Ambulance, Hospital, Incident } from '@/lib/dispatch/types'
import { Panel, SimulatedTag } from './panel'

type Layer = 'incidents' | 'hospitals' | 'ambulances'

const LAYERS: { id: Layer; label: string }[] = [
  { id: 'incidents', label: 'Incidents' },
  { id: 'hospitals', label: 'Hospitals' },
  { id: 'ambulances', label: 'Ambulances' },
]

const incidentTone = {
  critical: 'bg-emergency text-emergency-foreground',
  serious: 'bg-warning text-warning-foreground',
  stable: 'bg-info text-info-foreground',
} as const

const hospitalTone = {
  open: 'border-success text-success-strong',
  limited: 'border-warning text-warning-strong',
  diversion: 'border-emergency text-emergency-strong',
} as const

type OperationsMapProps = {
  incidents: Incident[]
  hospitals: Hospital[]
  ambulances: Ambulance[]
  selectedId: string
  onSelect: (incidentId: string) => void
  className?: string
}

export function OperationsMap({ incidents, hospitals, ambulances, selectedId, onSelect, className }: OperationsMapProps) {
  const [visible, setVisible] = useState<Record<Layer, boolean>>({ incidents: true, hospitals: true, ambulances: true })
  const selected = incidents.find((incident) => incident.id === selectedId)
  const destination = hospitals.find((hospital) => hospital.id === selected?.destinationHospitalId)
  const unit = ambulances.find((ambulance) => ambulance.id === selected?.ambulanceId)
  const active = incidents.filter((incident) => incident.status !== 'closed')

  return (
    <Panel
      title="Operations map"
      eyebrow="Central sector"
      className={className}
      bodyClassName="gap-3 p-3"
      actions={
        <>
          <div role="group" aria-label="Map layers" className="flex gap-1 rounded-md bg-muted p-1">
            {LAYERS.map((layer) => (
              <button
                key={layer.id}
                type="button"
                aria-pressed={visible[layer.id]}
                onClick={() => setVisible((current) => ({ ...current, [layer.id]: !current[layer.id] }))}
                className="h-7 rounded-sm px-2.5 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-elevation-1"
              >
                {layer.label}
              </button>
            ))}
          </div>
          <SimulatedTag label="Simulated positions" />
        </>
      }
    >
      <div
        className="relative min-h-80 flex-1 overflow-hidden rounded-md border border-border bg-muted/50 bg-[linear-gradient(var(--border)_1px,transparent_1px),linear-gradient(90deg,var(--border)_1px,transparent_1px)] bg-size-[10%_10%] md:min-h-105"
        aria-label="Schematic map placeholder. Interactive map integration pending."
        role="group"
      >
        <div aria-hidden className="absolute top-[44%] right-0 left-0 h-2 -rotate-3 bg-card/80" />
        <div aria-hidden className="absolute top-0 bottom-0 left-[58%] w-2 rotate-6 bg-card/80" />
        <div aria-hidden className="absolute top-[18%] right-[8%] left-[12%] h-1.5 rotate-12 bg-card/60" />

        <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full">
          {selected && unit && visible.ambulances ? (
            <line
              x1={unit.position.x}
              y1={unit.position.y}
              x2={selected.position.x}
              y2={selected.position.y}
              className="stroke-primary"
              strokeWidth={2}
              strokeDasharray="4 4"
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
          {selected && destination && visible.hospitals ? (
            <line
              x1={selected.position.x}
              y1={selected.position.y}
              x2={destination.position.x}
              y2={destination.position.y}
              className="stroke-success"
              strokeWidth={2.5}
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
        </svg>

        {visible.hospitals
          ? hospitals.map((hospital) => (
              <div
                key={hospital.id}
                className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1"
                style={{ left: `${hospital.position.x}%`, top: `${hospital.position.y}%` }}
              >
                <span
                  className={cn(
                    'flex size-7 items-center justify-center rounded-sm border-2 bg-card shadow-elevation-1',
                    hospitalTone[hospital.status],
                  )}
                >
                  <Cross className="size-4" strokeWidth={3} aria-hidden />
                  <span className="sr-only">
                    Hospital {hospital.name}, {hospital.status}
                  </span>
                </span>
                <span className="hidden rounded-sm bg-card/90 px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap shadow-elevation-1 sm:block">
                  {hospital.shortName}
                </span>
              </div>
            ))
          : null}

        {visible.ambulances
          ? ambulances.map((ambulance) => (
              <div
                key={ambulance.id}
                className="absolute flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 transition-[left,top] duration-1000 ease-linear"
                style={{ left: `${ambulance.position.x}%`, top: `${ambulance.position.y}%` }}
              >
                <span
                  className={cn(
                    'flex h-6 items-center gap-1 rounded-sm px-1.5 font-mono text-xs font-semibold shadow-elevation-2',
                    ambulance.status === 'out_of_service'
                      ? 'bg-neutral-subtle text-neutral-strong'
                      : ambulance.status === 'available'
                        ? 'bg-card text-foreground ring-1 ring-success'
                        : 'bg-navy text-navy-foreground',
                    ambulance.id === unit?.id && 'ring-2 ring-primary',
                  )}
                >
                  <AmbulanceIcon className="size-3.5" aria-hidden />
                  {ambulance.callSign}
                </span>
              </div>
            ))
          : null}

        {visible.incidents
          ? active.map((incident) => {
              const isSelected = incident.id === selectedId
              return (
                <button
                  key={incident.id}
                  type="button"
                  onClick={() => onSelect(incident.id)}
                  aria-pressed={isSelected}
                  aria-label={`Select ${incident.id}, ${incident.severity}: ${incident.title}`}
                  className="absolute z-10 -translate-x-1/2 -translate-y-full rounded-full outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  style={{ left: `${incident.position.x}%`, top: `${incident.position.y}%` }}
                >
                  <span className="relative flex flex-col items-center">
                    {isSelected ? (
                      <span
                        aria-hidden
                        className={cn('absolute top-1 size-8 animate-live-pulse rounded-full', incidentTone[incident.severity])}
                      />
                    ) : null}
                    <span
                      className={cn(
                        'relative flex size-8 items-center justify-center rounded-full border-2 border-card shadow-elevation-2',
                        incidentTone[incident.severity],
                        isSelected && 'size-9 ring-2 ring-foreground',
                      )}
                    >
                      <MapPin className="size-4" aria-hidden />
                    </span>
                    <span
                      className={cn(
                        'mt-1 rounded-sm px-1.5 py-0.5 font-mono text-xs font-semibold whitespace-nowrap shadow-elevation-1',
                        isSelected ? 'bg-foreground text-background' : 'bg-card/90 text-foreground',
                      )}
                    >
                      {incident.id.replace('INC-', '')}
                    </span>
                  </span>
                </button>
              )
            })
          : null}

        <span className="absolute top-2 left-2 rounded-sm bg-card/90 px-2 py-1 font-mono text-xs font-medium tracking-wider text-muted-foreground uppercase shadow-elevation-1">
          Map placeholder · schematic
        </span>
      </div>

      <ul aria-label="Map legend" className="flex flex-wrap gap-x-4 gap-y-2 px-1 text-xs text-muted-foreground">
        <LegendItem swatch="size-3 rounded-full bg-emergency" label="Critical incident" />
        <LegendItem swatch="size-3 rounded-full bg-warning" label="Serious" />
        <LegendItem swatch="size-3 rounded-full bg-info" label="Stable" />
        <LegendItem swatch="size-3 rounded-sm border-2 border-success" label="Hospital open" />
        <LegendItem swatch="size-3 rounded-sm border-2 border-warning" label="Limited" />
        <LegendItem swatch="size-3 rounded-sm border-2 border-emergency" label="Diversion" />
        <LegendItem swatch="h-0.5 w-4 bg-success" label="Destination route" />
        <LegendItem swatch="h-0.5 w-4 border-t-2 border-dashed border-primary" label="Unit to scene" />
      </ul>
    </Panel>
  )
}

function LegendItem({ swatch, label }: { swatch: string; label: string }) {
  return (
    <li className="flex items-center gap-1.5">
      <span aria-hidden className={swatch} />
      {label}
    </li>
  )
}
