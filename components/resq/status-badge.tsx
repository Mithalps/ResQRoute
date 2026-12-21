import { CircleCheck, CircleDot, Info, OctagonAlert, TriangleAlert } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

export type Severity = 'critical' | 'serious' | 'stable' | 'info' | 'neutral'

const severityConfig = {
  critical: { variant: 'emergency', icon: OctagonAlert, label: 'Critical' },
  serious: { variant: 'warning', icon: TriangleAlert, label: 'Serious' },
  stable: { variant: 'success', icon: CircleCheck, label: 'Stable' },
  info: { variant: 'info', icon: Info, label: 'Info' },
  neutral: { variant: 'neutral', icon: CircleDot, label: 'Unassigned' },
} as const

type StatusBadgeProps = {
  severity: Severity
  label?: string
  solid?: boolean
  className?: string
}

export function StatusBadge({ severity, label, solid, className }: StatusBadgeProps) {
  const config = severityConfig[severity]
  const Icon = config.icon
  const variant = solid && severity === 'critical' ? 'emergency-solid' : config.variant

  return (
    <Badge variant={variant} className={cn(className)}>
      <Icon aria-hidden />
      {label ?? config.label}
    </Badge>
  )
}

type LiveIndicatorProps = {
  label?: string
  tone?: 'emergency' | 'success' | 'primary'
  className?: string
}

const toneClass = {
  emergency: 'bg-emergency',
  success: 'bg-success',
  primary: 'bg-primary',
} as const

export function LiveIndicator({ label = 'Live', tone = 'success', className }: LiveIndicatorProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 font-mono text-xs font-medium tracking-wider text-muted-foreground uppercase',
        className,
      )}
    >
      <span className="relative flex size-2.5" aria-hidden>
        <span className={cn('absolute inset-0 animate-live-pulse rounded-full', toneClass[tone])} />
        <span className={cn('relative size-2.5 rounded-full', toneClass[tone])} />
      </span>
      {label}
    </span>
  )
}
