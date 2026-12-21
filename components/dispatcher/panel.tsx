import { FlaskConical } from 'lucide-react'
import type { ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

type PanelProps = {
  id?: string
  title: string
  eyebrow?: string
  actions?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}

export function Panel({ id, title, eyebrow, actions, children, className, bodyClassName }: PanelProps) {
  const headingId = `${id ?? title.toLowerCase().replace(/\W+/g, '-')}-heading`

  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn(
        'flex min-w-0 scroll-mt-20 flex-col rounded-lg border border-border bg-card text-card-foreground shadow-elevation-1',
        className,
      )}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          {eyebrow ? (
            <span className="font-mono text-xs font-medium tracking-widest text-muted-foreground uppercase">{eyebrow}</span>
          ) : null}
          <h2 id={headingId} className="text-sm font-bold text-balance">
            {title}
          </h2>
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </header>
      <div className={cn('flex flex-col gap-4 p-4', bodyClassName)}>{children}</div>
    </section>
  )
}

export function SimulatedTag({ label = 'Simulated' }: { label?: string }) {
  return (
    <Badge variant="outline" className="text-muted-foreground">
      <FlaskConical aria-hidden />
      {label}
    </Badge>
  )
}

export type Tone = 'emergency' | 'warning' | 'success' | 'info' | 'neutral'

export function ToneBadge({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return (
    <Badge variant={tone} className={className}>
      {children}
    </Badge>
  )
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-1 rounded-md border border-dashed border-border bg-muted/40 p-4">
      <p className="text-sm font-semibold">{title}</p>
      {children ? <div className="text-sm leading-relaxed text-muted-foreground">{children}</div> : null}
    </div>
  )
}
