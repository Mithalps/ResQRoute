import { Ambulance, BedDouble, ClipboardList, History, House, LayoutDashboard, Map, Settings, Siren, User } from 'lucide-react'
import { BottomNav, SidebarNav, TopBar } from '@/components/resq/navigation'
import { LiveIndicator } from '@/components/resq/status-badge'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Section } from './section'

export function NavigationSection() {
  return (
    <Section
      id="navigation"
      eyebrow="07 · Navigation"
      title="Sidebar on consoles, bottom bar on phones"
      description="Dispatcher and Hospital use a navy sidebar so the work area stays white and the eye lands on data. Citizens get a four-item bottom bar within thumb reach. Active items use aria-current and a visible indicator, not colour alone."
    >
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex overflow-hidden rounded-lg border border-border bg-background shadow-elevation-2 lg:col-span-2">
          <SidebarNav
            surface="Dispatch"
            className="hidden sm:flex"
            items={[
              { label: 'Live board', href: '#navigation', icon: LayoutDashboard, active: true },
              { label: 'Incidents', href: '#navigation', icon: Siren, count: 3, urgent: true },
              { label: 'Units', href: '#navigation', icon: Ambulance, count: 24 },
              { label: 'Map', href: '#navigation', icon: Map },
              { label: 'Settings', href: '#navigation', icon: Settings },
            ]}
          />
          <div className="flex min-w-0 flex-1 flex-col">
            <TopBar
              title="Live board"
              meta={<LiveIndicator />}
              actions={
                <Button size="sm" variant="emergency">
                  <Siren aria-hidden />
                  New incident
                </Button>
              }
            />
            <div className="flex flex-1 flex-col gap-4 p-4">
              <Tabs defaultValue="active">
                <TabsList variant="line">
                  <TabsTrigger value="active">Active · 12</TabsTrigger>
                  <TabsTrigger value="queued">Queued · 3</TabsTrigger>
                  <TabsTrigger value="closed">Closed</TabsTrigger>
                </TabsList>
              </Tabs>
              <div className="grid flex-1 grid-cols-2 gap-3">
                <div className="min-h-24 rounded-lg border border-dashed border-border bg-card" />
                <div className="min-h-24 rounded-lg border border-dashed border-border bg-card" />
              </div>
            </div>
          </div>
        </div>

        <div className="mx-auto flex w-full max-w-xs flex-col overflow-hidden rounded-2xl border-4 border-foreground/80 bg-background shadow-elevation-3">
          <TopBar title="ResQRoute" meta={<LiveIndicator label="Help on the way" tone="primary" />} />
          <div className="flex flex-1 flex-col gap-3 p-4">
            <div className="min-h-40 rounded-lg border border-dashed border-border bg-card" />
            <div className="h-14 rounded-lg border border-dashed border-border bg-card" />
          </div>
          <BottomNav
            label="Citizen navigation"
            items={[
              { label: 'Home', href: '#navigation', icon: House, active: true },
              { label: 'Reports', href: '#navigation', icon: ClipboardList },
              { label: 'History', href: '#navigation', icon: History },
              { label: 'Profile', href: '#navigation', icon: User },
            ]}
          />
        </div>
      </div>

      <div className="flex items-start gap-3 rounded-lg border border-border bg-card p-4 text-sm leading-relaxed text-muted-foreground">
        <BedDouble className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <p>
          Hospital uses the same SidebarNav with{' '}
          <code className="rounded-sm bg-muted px-1 font-mono text-foreground">surface=&quot;Hospital&quot;</code>,
          collapsing to an icon rail on md tablets. Below sm every console falls back to a top bar with a menu sheet.
        </p>
      </div>
    </Section>
  )
}
