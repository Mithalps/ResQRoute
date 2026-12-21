import { Building2, Headset, Smartphone, type LucideIcon } from 'lucide-react'
import { RuleList, Section } from './section'

const interfaces: { name: string; icon: LucideIcon; context: string; rules: string[] }[] = [
  {
    name: 'Citizen / Rider',
    icon: Smartphone,
    context: 'One hand, outdoors, possibly injured or in shock.',
    rules: [
      'Mobile-first, 4-column grid, bottom navigation.',
      'Primary actions xl (56px) and full width.',
      'Body text 16px minimum, one task per screen.',
      'Light theme default; follows system preference.',
      'Plain language: "Help is 4 minutes away", not "ETA 04:32".',
    ],
  },
  {
    name: 'Emergency Dispatcher',
    icon: Headset,
    context: 'Multi-monitor, long shifts, low ambient light, constant interruption.',
    rules: [
      'Full-bleed 12-column layout from xl, sidebar + work area + detail panel.',
      'Dark theme recommended for night shifts; both themes supported.',
      'Dense tables (48px rows), 14px body, mono numerals.',
      'Keyboard shortcuts for every high-frequency action.',
      'Critical items pinned to top and marked with red border plus label.',
    ],
  },
  {
    name: 'Hospital',
    icon: Building2,
    context: 'Shared wall tablets and desks in emergency departments.',
    rules: [
      'md–lg tablets: 8-column grid, sidebar collapses to icon rail.',
      'Touch targets 48px (lg) for gloved use.',
      'Incoming patients shown as IncidentCards with live ETA.',
      'Light theme default for clinically lit rooms.',
      'Capacity warnings use warning amber, never red, until full.',
    ],
  },
]

export function InterfacesSection() {
  return (
    <Section
      id="interfaces"
      eyebrow="08 · Interfaces"
      title="One system, three contexts"
      description="All three products import the same tokens and components. What changes is density, default theme and the size of the primary action, never the colours or the names of incident stages."
    >
      <ul className="grid gap-4 lg:grid-cols-3">
        {interfaces.map((i) => (
          <li key={i.name} className="flex flex-col gap-4 rounded-lg border border-border bg-card p-5 shadow-elevation-1">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-md bg-navy text-navy-foreground">
                <i.icon className="size-5" aria-hidden />
              </span>
              <h3 className="text-lg font-bold">{i.name}</h3>
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">{i.context}</p>
            <ul className="flex flex-col gap-2 border-t border-border pt-4 text-sm leading-relaxed">
              {i.rules.map((r) => (
                <li key={r} className="flex gap-2">
                  <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" />
                  {r}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </Section>
  )
}

const a11y = [
  { title: 'Contrast', body: 'All text pairs meet WCAG 2.2 AA (4.5:1); status pairs reach 7:1 or higher in both themes.' },
  { title: 'Focus', body: '2px blue outline with 2px offset plus a soft ring on every interactive element. Never removed.' },
  { title: 'Not colour alone', body: 'Severity always combines colour, icon and text. Timeline steps add screen-reader state.' },
  { title: 'Motion', body: 'Only live indicators pulse. prefers-reduced-motion disables all animation and transitions.' },
  { title: 'Targets', body: '44px minimum on touch surfaces. 32px permitted only for desktop inline table actions.' },
  { title: 'Semantics', body: 'Labelled landmarks, aria-current for nav and steps, described-by for hints and errors.' },
]

export function AccessibilitySection() {
  return (
    <Section
      id="accessibility"
      eyebrow="09 · Accessibility"
      title="Accessible is the operational standard"
      description="Emergency software is used by people under stress, in poor light, with reduced dexterity. These rules are requirements, not enhancements."
    >
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {a11y.map((a) => (
          <li key={a.title} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-5">
            <h3 className="font-bold">{a.title}</h3>
            <p className="text-sm leading-relaxed text-muted-foreground">{a.body}</p>
          </li>
        ))}
      </ul>
      <RuleList
        rules={[
          { do: 'Write button labels as verbs with objects: "Dispatch A-14".', dont: 'Use "OK", "Submit" or "Yes" on consequential actions.' },
          { do: 'Announce live changes with polite live regions; critical ones assertively.', dont: 'Auto-dismiss toasts that carry critical information.' },
          { do: 'Keep the dark theme at equal contrast, not just inverted.', dont: 'Ship a feature that has only been checked in one theme.' },
        ]}
      />
    </Section>
  )
}
