import type { LucideIcon } from 'lucide-react'
import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { cn } from '@/lib/utils'

type MetricTileProps = {
  label: string
  value: string
  unit?: string
  icon?: LucideIcon
  trend?: { direction: 'up' | 'down'; text: string; tone: 'success' | 'emergency' | 'neutral' }
  status?: 'default' | 'emergency' | 'warning'
  className?: string
}

const trendTone = {
  success: 'text-success-strong',
  emergency: 'text-emergency-strong',
  neutral: 'text-muted-foreground',
} as const

const statusBorder = {
  default: 'border-border',
  emergency: 'border-emergency/50 shadow-emergency',
  warning: 'border-warning/60',
} as const

export function MetricTile({
  label,
  value,
  unit,
  icon: Icon,
  trend,
  status = 'default',
  className,
}: MetricTileProps) {
  const TrendIcon = trend?.direction === 'down' ? ArrowDownRight : ArrowUpRight

  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-lg border bg-card p-4 text-card-foreground shadow-elevation-1',
        statusBorder[status],
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-muted-foreground">{label}</span>
        {Icon ? (
          <Icon
            aria-hidden
            className={cn(
              'size-4',
              status === 'emergency' ? 'text-emergency' : status === 'warning' ? 'text-warning-strong' : 'text-muted-foreground',
            )}
          />
        ) : null}
      </div>
      <div className="flex items-baseline gap-1">
        <span className="font-mono text-3xl font-semibold tracking-tight tabular-nums">{value}</span>
        {unit ? <span className="text-sm font-medium text-muted-foreground">{unit}</span> : null}
      </div>
      {trend ? (
        <span className={cn('inline-flex items-center gap-1 text-xs font-semibold', trendTone[trend.tone])}>
          <TrendIcon className="size-3.5" aria-hidden />
          {trend.text}
        </span>
      ) : null}
    </div>
  )
}
