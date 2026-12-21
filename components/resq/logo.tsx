import { cn } from '@/lib/utils'

type LogoMarkProps = {
  className?: string
  title?: string
}

export function LogoMark({ className, title }: LogoMarkProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={cn('size-8 shrink-0', className)}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <rect width="32" height="32" rx="8" className="fill-brand-navy" />
      <path
        d="M8 23V16.5C8 13.46 10.46 11 13.5 11H17"
        fill="none"
        strokeWidth="2.75"
        strokeLinecap="round"
        className="stroke-brand-sky"
      />
      <circle cx="8" cy="23.5" r="2.75" className="fill-brand-white" />
      <path d="M20 6.5h4v4.5h4.5v4h-4.5v4.5h-4V15h-4.5v-4H20z" className="fill-brand-white" />
    </svg>
  )
}

type LogoProps = {
  className?: string
  markClassName?: string
  inverted?: boolean
  tagline?: string
}

export function Logo({ className, markClassName, inverted, tagline }: LogoProps) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark className={markClassName} />
      <span className="flex flex-col leading-none">
        <span
          className={cn(
            'text-lg font-extrabold tracking-tight',
            inverted ? 'text-sidebar-accent-foreground' : 'text-foreground',
          )}
        >
          ResQ<span className={inverted ? 'text-brand-sky' : 'text-primary'}>Route</span>
        </span>
        {tagline ? (
          <span
            className={cn(
              'mt-1 font-mono text-[0.625rem] font-medium tracking-widest uppercase',
              inverted ? 'text-sidebar-foreground' : 'text-muted-foreground',
            )}
          >
            {tagline}
          </span>
        ) : null}
      </span>
    </span>
  )
}
