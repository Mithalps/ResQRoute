import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

type SectionProps = {
  id: string
  eyebrow: string
  title: string
  description?: string
  children: ReactNode
  className?: string
}

export function Section({ id, eyebrow, title, description, children, className }: SectionProps) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className={cn('scroll-mt-24 flex flex-col gap-8', className)}>
      <header className="flex max-w-2xl flex-col gap-2">
        <span className="font-mono text-xs font-medium tracking-widest text-primary uppercase">{eyebrow}</span>
        <h2 id={`${id}-heading`} className="text-2xl font-bold tracking-tight text-balance md:text-3xl">
          {title}
        </h2>
        {description ? <p className="leading-relaxed text-pretty text-muted-foreground">{description}</p> : null}
      </header>
      {children}
    </section>
  )
}

export function Specimen({
  label,
  children,
  className,
}: {
  label: string
  children: ReactNode
  className?: string
}) {
  return (
    <figure className={cn('flex flex-col overflow-hidden rounded-lg border border-border bg-card', className)}>
      <div className="flex flex-1 flex-wrap items-center gap-3 p-5">{children}</div>
      <figcaption className="border-t border-border bg-muted px-5 py-2 font-mono text-xs text-muted-foreground">
        {label}
      </figcaption>
    </figure>
  )
}

export function RuleList({ rules }: { rules: { do: string; dont: string }[] }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="flex flex-col gap-3 rounded-lg border border-success/40 bg-success-subtle p-5">
        <h3 className="text-sm font-bold text-success-strong">Do</h3>
        <ul className="flex flex-col gap-2 text-sm leading-relaxed text-foreground">
          {rules.map((r) => (
            <li key={r.do} className="flex gap-2">
              <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-success" />
              {r.do}
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-col gap-3 rounded-lg border border-emergency/40 bg-emergency-subtle p-5">
        <h3 className="text-sm font-bold text-emergency-strong">{"Don't"}</h3>
        <ul className="flex flex-col gap-2 text-sm leading-relaxed text-foreground">
          {rules.map((r) => (
            <li key={r.dont} className="flex gap-2">
              <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-emergency" />
              {r.dont}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
