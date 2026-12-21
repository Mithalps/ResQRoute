import { StatusBadge, type Severity } from '@/components/resq/status-badge'
import {
  brandColors,
  breakpoints,
  controlSizes,
  elevationScale,
  radiusScale,
  semanticColors,
  spacingScale,
  typeScale,
} from '@/lib/tokens'
import { cn } from '@/lib/utils'
import { RuleList, Section } from './section'

const swatchBg: Record<string, string> = {
  '--brand-navy': 'bg-brand-navy',
  '--brand-blue': 'bg-brand-blue',
  '--brand-sky': 'bg-brand-sky',
  '--brand-white': 'bg-brand-white',
}

const semanticClasses = {
  emergency: { base: 'bg-emergency text-emergency-foreground', subtle: 'bg-emergency-subtle text-emergency-strong', severity: 'critical' },
  warning: { base: 'bg-warning text-warning-foreground', subtle: 'bg-warning-subtle text-warning-strong', severity: 'serious' },
  success: { base: 'bg-success text-success-foreground', subtle: 'bg-success-subtle text-success-strong', severity: 'stable' },
  info: { base: 'bg-info text-info-foreground', subtle: 'bg-info-subtle text-info-strong', severity: 'info' },
  neutral: { base: 'bg-neutral text-neutral-foreground', subtle: 'bg-neutral-subtle text-neutral-strong', severity: 'neutral' },
} as const

const surfaceTokens = [
  { token: 'background', cls: 'bg-background' },
  { token: 'card', cls: 'bg-card' },
  { token: 'muted', cls: 'bg-muted' },
  { token: 'secondary', cls: 'bg-secondary' },
  { token: 'border', cls: 'bg-border' },
  { token: 'foreground', cls: 'bg-foreground' },
  { token: 'muted-foreground', cls: 'bg-muted-foreground' },
  { token: 'primary', cls: 'bg-primary' },
  { token: 'sidebar', cls: 'bg-sidebar' },
]

export function ColourSection() {
  return (
    <Section
      id="colour"
      eyebrow="02 · Colour"
      title="Navy for trust, blue for action, red for life"
      description="The brand palette is deliberately cold and quiet. Semantic colours sit on top and always carry a meaning, an icon and a text label, so status is never communicated by colour alone."
    >
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {brandColors.map((c) => (
          <div key={c.token} className="flex flex-col overflow-hidden rounded-lg border border-border bg-card">
            <div className={cn('h-28 border-b border-border', swatchBg[c.token])} />
            <div className="flex flex-col gap-1 p-4">
              <span className="font-bold">{c.name}</span>
              <span className="font-mono text-xs text-muted-foreground">
                {c.hex} · {c.token}
              </span>
              <span className="text-sm leading-relaxed text-muted-foreground">{c.usage}</span>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="text-lg font-bold">Semantic status</h3>
        <div className="overflow-hidden rounded-lg border border-border">
          {semanticColors.map((s) => {
            const cls = semanticClasses[s.token]
            return (
              <div
                key={s.token}
                className="grid grid-cols-1 items-center gap-4 border-b border-border bg-card p-4 last:border-b-0 md:grid-cols-12"
              >
                <div className="flex items-center gap-3 md:col-span-3">
                  <StatusBadge severity={cls.severity as Severity} />
                  <span className="font-mono text-xs text-muted-foreground">--{s.token}</span>
                </div>
                <p className="text-sm leading-relaxed text-muted-foreground md:col-span-4">{s.meaning}</p>
                <div className="flex gap-2 md:col-span-3">
                  <span className={cn('flex h-10 flex-1 items-center justify-center rounded-md text-xs font-semibold', cls.base)}>
                    base
                  </span>
                  <span className={cn('flex h-10 flex-1 items-center justify-center rounded-md text-xs font-semibold', cls.subtle)}>
                    subtle / strong
                  </span>
                </div>
                <span className="font-mono text-xs text-muted-foreground md:col-span-2">
                  <span className="dark:hidden">{s.light.contrast}</span>
                  <span className="hidden dark:inline">{s.dark.contrast}</span>
                </span>
              </div>
            )
          })}
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="text-lg font-bold">Surface and text tokens</h3>
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Toggle the theme in the header to see every token remap. Components only ever reference these names, never
          raw hex values, so light and dark stay in lockstep.
        </p>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-9">
          {surfaceTokens.map((t) => (
            <div key={t.token} className="flex flex-col gap-2">
              <div className={cn('h-14 rounded-md border border-border', t.cls)} />
              <span className="font-mono text-xs text-muted-foreground">{t.token}</span>
            </div>
          ))}
        </div>
      </div>

      <RuleList
        rules={[
          { do: 'Reserve emergency red for life-critical states and destructive confirmation.', dont: 'Use red for brand moments, hover states or decoration.' },
          { do: 'Pair every status colour with an icon and a word.', dont: 'Rely on a coloured dot alone to tell critical from stable.' },
          { do: 'Use the subtle/strong pair for badges and inline alerts.', dont: 'Put white text on warning amber; it fails contrast.' },
        ]}
      />
    </Section>
  )
}

export function TypeSection() {
  return (
    <Section
      id="type"
      eyebrow="03 · Typography"
      title="Public Sans for words, JetBrains Mono for numbers"
      description="Public Sans was designed for civic and government interfaces: neutral, highly legible and open at small sizes. JetBrains Mono gives ETAs, IDs and counters fixed-width digits that never jitter while they update."
    >
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        {typeScale.map((t) => (
          <div
            key={t.name}
            className="grid grid-cols-1 gap-2 border-b border-border p-5 last:border-b-0 md:grid-cols-12 md:items-baseline md:gap-6"
          >
            <div className="flex flex-col gap-0.5 md:col-span-3">
              <span className="text-sm font-semibold">{t.name}</span>
              <span className="font-mono text-xs text-muted-foreground">{t.spec}</span>
            </div>
            <p className={cn('truncate md:col-span-6', t.className)}>
              {t.name === 'Data' ? '04:32' : t.name === 'Overline' ? 'INC-2026-04817' : 'Unit A-14 arriving at St. Mary’s'}
            </p>
            <span className="text-sm text-muted-foreground md:col-span-3">{t.usage}</span>
          </div>
        ))}
      </div>
    </Section>
  )
}

const radiusClass: Record<string, string> = {
  'rounded-sm': 'rounded-sm',
  'rounded-md': 'rounded-md',
  'rounded-lg': 'rounded-lg',
  'rounded-xl': 'rounded-xl',
  'rounded-full': 'rounded-full',
}

const shadowClass: Record<string, string> = {
  'shadow-elevation-1': 'shadow-elevation-1',
  'shadow-elevation-2': 'shadow-elevation-2',
  'shadow-elevation-3': 'shadow-elevation-3',
  'shadow-elevation-4': 'shadow-elevation-4',
  'shadow-emergency': 'shadow-emergency border-emergency/50',
}

export function FoundationsSection() {
  return (
    <Section
      id="foundations"
      eyebrow="04 · Foundations"
      title="Spacing, shape, depth and layout"
      description="A 4px base grid, restrained radii and five elevation levels. Depth signals interactivity and layering; it is never used to make something look important."
    >
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-5">
          <h3 className="text-lg font-bold">Spacing · 4px base</h3>
          <ul className="flex flex-col gap-3">
            {spacingScale.map((s) => (
              <li key={s.token} className="grid grid-cols-12 items-center gap-3 text-sm">
                <span className="col-span-2 font-mono text-xs text-muted-foreground">
                  {s.token} · {s.px}
                </span>
                <span className="col-span-4">
                  <span className="block h-3 rounded-sm bg-primary" style={{ width: s.px * 2 }} />
                </span>
                <span className="col-span-6 text-muted-foreground">{s.usage}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-5">
          <h3 className="text-lg font-bold">Control heights</h3>
          <ul className="flex flex-col gap-3">
            {controlSizes.map((c) => (
              <li key={c.size} className="flex items-center gap-4 text-sm">
                <span
                  className="flex w-20 shrink-0 items-center justify-center rounded-md border border-primary/40 bg-info-subtle font-mono text-xs text-info-strong"
                  style={{ height: c.height }}
                >
                  {c.height}px
                </span>
                <span className="flex flex-col">
                  <span className="font-semibold">{c.size}</span>
                  <span className="text-muted-foreground">{c.usage}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Touch targets on Citizen and Hospital tablets are never smaller than 44px. Dispatcher desktop may use 32px
            inline actions inside tables.
          </p>
        </div>

        <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-5">
          <h3 className="text-lg font-bold">Radius</h3>
          <div className="flex flex-wrap gap-4">
            {radiusScale.map((r) => (
              <div key={r.token} className="flex w-24 flex-col items-center gap-2 text-center">
                <span className={cn('size-16 border-2 border-primary bg-info-subtle', radiusClass[r.token])} />
                <span className="font-mono text-xs">{r.value}</span>
                <span className="text-xs text-muted-foreground">{r.usage}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-4 rounded-lg border border-border bg-muted p-5">
          <h3 className="text-lg font-bold">Elevation</h3>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {elevationScale.map((e) => (
              <div
                key={e.token}
                className={cn('flex flex-col gap-1 rounded-lg border border-border bg-card p-3', shadowClass[e.token])}
              >
                <span className="font-mono text-xs font-semibold">{e.token.replace('shadow-', '')}</span>
                <span className="text-xs leading-relaxed text-muted-foreground">{e.usage}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-5">
        <h3 className="text-lg font-bold">Responsive layout grid</h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-xl text-sm">
            <caption className="sr-only">Breakpoints, columns and gutters</caption>
            <thead>
              <tr className="border-b border-border text-left text-xs tracking-wide text-muted-foreground uppercase">
                <th scope="col" className="py-2 pr-4 font-semibold">Breakpoint</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Min width</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Columns</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Gutter</th>
                <th scope="col" className="py-2 font-semibold">Primary target</th>
              </tr>
            </thead>
            <tbody>
              {breakpoints.map((b) => (
                <tr key={b.name} className="border-b border-border last:border-b-0">
                  <td className="py-2.5 pr-4 font-mono font-semibold">{b.name}</td>
                  <td className="py-2.5 pr-4 font-mono tabular-nums">{b.min}px</td>
                  <td className="py-2.5 pr-4 font-mono tabular-nums">{b.columns}</td>
                  <td className="py-2.5 pr-4 font-mono tabular-nums">{b.gutter}px</td>
                  <td className="py-2.5 text-muted-foreground">{b.target}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Content max width is 1280px for documents. Operational consoles are full-bleed: a fixed 256px sidebar, a
          fluid work area and an optional 360px detail panel that collapses into a sheet below xl.
        </p>
      </div>
    </Section>
  )
}
