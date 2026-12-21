import { Logo, LogoMark } from '@/components/resq/logo'
import { INCIDENT_STAGES, RouteTimeline } from '@/components/resq/route-timeline'
import { Section } from './section'

const principles = [
  {
    title: 'Status before style',
    body: 'Every screen answers "what is happening and what do I do next" before anything else. Colour is reserved for meaning, never decoration.',
  },
  {
    title: 'Calm under pressure',
    body: 'Navy and white keep the baseline quiet so a single red signal is impossible to miss. Motion only ever indicates something live.',
  },
  {
    title: 'One route, three hands',
    body: 'Citizen, dispatcher and hospital see the same incident through the same stages, names and colours. Nothing gets translated at handover.',
  },
]

export function BrandSection() {
  return (
    <Section
      id="brand"
      eyebrow="01 · Identity"
      title="A route that ends in care"
      description="The ResQRoute mark joins a point of incident to a medical cross with a single unbroken route line. It reads as both navigation and aid, and stays legible at 16px."
    >
      <div className="grid gap-4 lg:grid-cols-5">
        <div className="flex flex-col justify-between gap-10 rounded-xl bg-brand-navy p-8 lg:col-span-3">
          <Logo inverted tagline="Accident to hospital" markClassName="size-12" className="[&_span:first-child]:text-3xl" />
          <div className="rounded-lg border border-sidebar-border bg-sidebar p-4 text-sidebar-foreground">
            <RouteTimeline steps={INCIDENT_STAGES} current={3} className="[&_span]:text-sidebar-accent-foreground" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 lg:col-span-2">
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border bg-card p-6">
            <LogoMark className="size-16" title="ResQRoute mark" />
            <span className="font-mono text-xs text-muted-foreground">Mark · min 16px</span>
          </div>
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border bg-card p-6">
            <div className="flex items-end gap-3">
              <LogoMark className="size-10" />
              <LogoMark className="size-6" />
              <LogoMark className="size-4" />
            </div>
            <span className="font-mono text-xs text-muted-foreground">40 · 24 · 16px</span>
          </div>
          <div className="col-span-2 flex flex-col gap-2 rounded-xl border border-border bg-card p-6">
            <span className="text-sm font-semibold">Clear space and usage</span>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Keep clear space equal to the cross height on all sides. Use the navy tile on light surfaces and on navy
              itself. Never recolour the mark red: red belongs to emergencies, not the brand.
            </p>
          </div>
        </div>
      </div>

      <ul className="grid gap-4 md:grid-cols-3">
        {principles.map((p) => (
          <li key={p.title} className="flex flex-col gap-2 border-t-2 border-foreground pt-4">
            <h3 className="text-lg font-bold">{p.title}</h3>
            <p className="text-sm leading-relaxed text-muted-foreground">{p.body}</p>
          </li>
        ))}
      </ul>
    </Section>
  )
}
