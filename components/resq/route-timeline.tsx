import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

export type RouteStep = {
  label: string
  time?: string
  detail?: string
}

export const INCIDENT_STAGES: RouteStep[] = [
  { label: 'Reported' },
  { label: 'Dispatched' },
  { label: 'En route' },
  { label: 'On scene' },
  { label: 'To hospital' },
  { label: 'Handover' },
]

type RouteTimelineProps = {
  steps: RouteStep[]
  current: number
  orientation?: 'horizontal' | 'vertical'
  tone?: 'primary' | 'emergency'
  className?: string
}

export function RouteTimeline({
  steps,
  current,
  orientation = 'horizontal',
  tone = 'primary',
  className,
}: RouteTimelineProps) {
  const isVertical = orientation === 'vertical'
  const fill = tone === 'emergency' ? 'bg-emergency' : 'bg-primary'
  const ring = tone === 'emergency' ? 'ring-emergency/25 border-emergency' : 'ring-primary/25 border-primary'
  const text = tone === 'emergency' ? 'text-emergency-strong' : 'text-primary'

  return (
    <ol
      aria-label="Incident progress"
      className={cn(isVertical ? 'flex flex-col' : 'flex w-full items-start', className)}
    >
      {steps.map((step, index) => {
        const state = index < current ? 'done' : index === current ? 'current' : 'upcoming'
        const isLast = index === steps.length - 1

        return (
          <li
            key={step.label}
            aria-current={state === 'current' ? 'step' : undefined}
            className={cn(
              'relative flex',
              isVertical ? 'gap-3 pb-5 last:pb-0' : 'min-w-0 flex-1 flex-col items-center gap-2 text-center',
            )}
          >
            {!isLast ? (
              <span
                aria-hidden
                className={cn(
                  'absolute',
                  isVertical ? 'top-6 bottom-0 left-2.75 w-0.5' : 'top-2.75 left-1/2 h-0.5 w-full',
                  index < current ? fill : 'bg-border',
                )}
              />
            ) : null}

            <span
              aria-hidden
              className={cn(
                'relative z-10 flex size-6 shrink-0 items-center justify-center rounded-full border-2',
                state === 'done' && cn(fill, 'border-transparent text-primary-foreground'),
                state === 'current' && cn('bg-card ring-4', ring),
                state === 'upcoming' && 'border-border bg-card',
              )}
            >
              {state === 'done' ? <Check className="size-3.5" strokeWidth={3} /> : null}
              {state === 'current' ? <span className={cn('size-2 rounded-full', fill)} /> : null}
            </span>

            <span className={cn('flex min-w-0 flex-col', isVertical ? 'pt-0.5' : 'items-center px-1')}>
              <span
                className={cn(
                  'text-xs font-semibold text-pretty sm:text-sm',
                  state === 'current' ? text : state === 'done' ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                {step.label}
                <span className="sr-only">
                  {state === 'done' ? ' (completed)' : state === 'current' ? ' (in progress)' : ' (pending)'}
                </span>
              </span>
              {step.time ? (
                <span className="font-mono text-xs text-muted-foreground tabular-nums">{step.time}</span>
              ) : null}
              {step.detail && isVertical ? (
                <span className="text-sm leading-relaxed text-muted-foreground">{step.detail}</span>
              ) : null}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
