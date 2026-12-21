import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Logo } from './logo'

export type NavItem = {
  label: string
  href: string
  icon: LucideIcon
  count?: number
  urgent?: boolean
  active?: boolean
}

type SidebarNavProps = {
  items: NavItem[]
  surface: string
  footer?: ReactNode
  className?: string
}

export function SidebarNav({ items, surface, footer, className }: SidebarNavProps) {
  return (
    <aside
      className={cn(
        'flex w-64 shrink-0 flex-col gap-6 border-r border-sidebar-border bg-sidebar p-4 text-sidebar-foreground',
        className,
      )}
    >
      <Logo inverted tagline={surface} />
      <nav aria-label={`${surface} navigation`} className="flex flex-1 flex-col">
        <ul className="flex flex-col gap-1">
          {items.map((item) => (
            <li key={item.label}>
              <a
                href={item.href}
                aria-current={item.active ? 'page' : undefined}
                className={cn(
                  'flex h-10 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sidebar-ring',
                  item.active && 'bg-sidebar-accent text-sidebar-accent-foreground shadow-[inset_3px_0_0_var(--sidebar-primary)]',
                )}
              >
                <item.icon className="size-4.5 shrink-0" aria-hidden />
                <span className="flex-1 truncate">{item.label}</span>
                {item.count !== undefined ? (
                  <span
                    className={cn(
                      'min-w-6 rounded-sm px-1.5 py-0.5 text-center font-mono text-xs font-semibold tabular-nums',
                      item.urgent ? 'bg-emergency text-emergency-foreground' : 'bg-sidebar-border text-sidebar-accent-foreground',
                    )}
                  >
                    {item.count}
                    {item.urgent ? <span className="sr-only"> urgent</span> : null}
                  </span>
                ) : null}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {footer}
    </aside>
  )
}

type BottomNavProps = {
  items: NavItem[]
  label: string
  className?: string
}

export function BottomNav({ items, label, className }: BottomNavProps) {
  return (
    <nav aria-label={label} className={cn('border-t border-border bg-card pb-[env(safe-area-inset-bottom)]', className)}>
      <ul className="flex">
        {items.map((item) => (
          <li key={item.label} className="flex-1">
            <a
              href={item.href}
              aria-current={item.active ? 'page' : undefined}
              className={cn(
                'relative flex min-h-14 flex-col items-center justify-center gap-1 px-1 text-xs font-semibold text-muted-foreground outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                item.active && 'text-primary',
              )}
            >
              {item.active ? (
                <span aria-hidden className="absolute inset-x-6 top-0 h-0.5 rounded-full bg-primary" />
              ) : null}
              <item.icon className="size-5" aria-hidden />
              {item.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}

type TopBarProps = {
  title: string
  meta?: ReactNode
  actions?: ReactNode
  className?: string
}

export function TopBar({ title, meta, actions, className }: TopBarProps) {
  return (
    <header
      className={cn(
        'flex min-h-14 flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-4 py-2 md:px-6',
        className,
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
        <h2 className="text-base font-bold">{title}</h2>
        {meta}
      </div>
      {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
    </header>
  )
}
