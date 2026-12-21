import { Ambulance, Cross, MapPin } from 'lucide-react'
import type { MapPoint } from '@/lib/dispatch/types'
import { cn } from '@/lib/utils'

export type MapMarker = {
  id: string
  position: MapPoint
  kind: 'incident' | 'ambulance' | 'hospital'
  label: string
}

const KIND_STYLE = {
  incident: { icon: MapPin, className: 'bg-emergency text-emergency-foreground' },
  ambulance: { icon: Ambulance, className: 'bg-primary text-primary-foreground' },
  hospital: { icon: Cross, className: 'bg-success text-primary-foreground' },
} as const

type LocationMapProps = {
  markers: MapMarker[]
  label: string
  className?: string
}

/** Schematic map of the synthetic demo sector. Not a real street map. */
export function LocationMap({ markers, label, className }: LocationMapProps) {
  return (
    <figure className={cn('flex flex-col gap-2', className)}>
      <div
        role="img"
        aria-label={label}
        className="relative aspect-video w-full overflow-hidden rounded-lg border border-border bg-muted"
        style={{
          backgroundImage:
            'linear-gradient(var(--border) 1px, transparent 1px), linear-gradient(90deg, var(--border) 1px, transparent 1px)',
          backgroundSize: '10% 12.5%',
        }}
      >
        <span aria-hidden className="absolute top-[46%] right-0 left-0 h-1.5 bg-card" />
        <span aria-hidden className="absolute top-0 bottom-0 left-[55%] w-1.5 bg-card" />
        {markers.map((marker) => {
          const style = KIND_STYLE[marker.kind]
          const Icon = style.icon
          return (
            <span
              key={marker.id}
              aria-hidden
              title={marker.label}
              className={cn(
                'absolute flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full shadow-sm ring-2 ring-card transition-[left,top] duration-1000 ease-linear',
                style.className,
              )}
              style={{ left: `${marker.position.x}%`, top: `${marker.position.y}%` }}
            >
              <Icon className="size-4" />
            </span>
          )
        })}
      </div>
      <figcaption className="text-xs text-muted-foreground">Schematic demo map. Positions are approximate.</figcaption>
    </figure>
  )
}
