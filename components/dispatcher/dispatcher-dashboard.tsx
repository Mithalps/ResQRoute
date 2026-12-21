'use client'

import { Activity, Ambulance, BarChart3, FileClock, Hospital, LayoutDashboard, Siren } from 'lucide-react'
import { useMemo, useState, useSyncExternalStore } from 'react'
import { SidebarNav, type NavItem } from '@/components/resq/navigation'
import { LiveIndicator } from '@/components/resq/status-badge'
import { useDispatchSource } from '@/lib/dispatch/client'
import { formatCountdown } from '@/lib/dispatch/format'
import { rankHospitals } from '@/lib/dispatch/matching'
import type { DispatchCommand, DispatchSnapshot } from '@/lib/dispatch/types'
import type { DispatchState } from '@/lib/dispatch/workflow'
import { cn } from '@/lib/utils'
import { AcceptanceMonitor } from './acceptance-monitor'
import { AmbulanceCoordination } from './ambulance-coordination'
import { AuditTimeline } from './audit-timeline'
import { DemoNotice } from './demo-notice'
import { DispatcherTopBar, type DispatchNotification } from './dispatcher-top-bar'
import { HospitalMatching } from './hospital-matching'
import { IncidentDetail } from './incident-detail'
import { IncidentQueue } from './incident-queue'
import { OperationsMap } from './operations-map'
import { OverviewMetrics } from './overview-metrics'
import { FleetTable, HospitalNetwork } from './resource-tables'
import { ShiftAnalytics } from './shift-analytics'

function subscribeHash(callback: () => void) {
  window.addEventListener('hashchange', callback)
  return () => window.removeEventListener('hashchange', callback)
}

function useHash() {
  return useSyncExternalStore(
    subscribeHash,
    () => window.location.hash || '#overview',
    () => '#overview',
  )
}

function buildNotifications(state: DispatchState): DispatchNotification[] {
  const items: DispatchNotification[] = []
  for (const incident of state.incidents) {
    if (incident.status === 'closed') continue
    const pending = incident.offers.find((offer) => offer.status === 'pending')
    const hospital = state.hospitals.find((item) => item.id === pending?.hospitalId)
    if (incident.status === 'reported' && incident.severity === 'critical') {
      items.push({ id: `${incident.id}-verify`, incidentId: incident.id, title: `${incident.id} needs verification`, detail: incident.title, tone: 'emergency' })
    } else if (incident.status === 'reported' && incident.reportKey) {
      items.push({ id: `${incident.id}-citizen`, incidentId: incident.id, title: `New citizen report ${incident.id}`, detail: incident.address, tone: 'warning' })
    }
    if (incident.status === 'awaiting_acceptance' && !pending && !incident.escalated) {
      items.push({ id: `${incident.id}-stalled`, incidentId: incident.id, title: `${incident.id}: fallback exhausted`, detail: 'Escalate for manual placement', tone: 'emergency' })
    }
    if (pending && hospital) {
      const remaining = (pending.expiresAt - state.now) / 1000
      items.push({
        id: `${incident.id}-pending`,
        incidentId: incident.id,
        title: `${hospital.shortName} response due ${formatCountdown(remaining)}`,
        detail: `${incident.id} · ${incident.title}`,
        tone: remaining <= 20 ? 'emergency' : 'warning',
      })
    }
    if (incident.status === 'destination_confirmed') {
      items.push({ id: `${incident.id}-unit`, incidentId: incident.id, title: `${incident.id} needs a unit`, detail: 'Destination confirmed, no ambulance assigned', tone: 'info' })
    }
  }
  return items
}

export function DispatcherDashboard({ snapshot }: { snapshot: DispatchSnapshot }) {
  const source = useDispatchSource(snapshot, { scope: 'dispatcher' })
  const { state } = source
  const [selectedId, setSelectedId] = useState(state.selectedId)
  const hash = useHash()

  const selected = state.incidents.find((incident) => incident.id === selectedId) ?? state.incidents[0]
  const rankings = useMemo(() => (selected ? rankHospitals(selected, state.hospitals) : []), [selected, state.hospitals])
  const notifications = buildNotifications(state)

  const runCommand = (command: DispatchCommand) => {
    void source.send(command)
  }

  const select = (incidentId: string) => setSelectedId(incidentId)

  const openIncident = (incidentId: string) => {
    select(incidentId)
    document.getElementById('incident-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const active = state.incidents.filter((incident) => incident.status !== 'closed')
  const navItems: NavItem[] = [
    { label: 'Overview', href: '#overview', icon: LayoutDashboard },
    {
      label: 'Active Incidents',
      href: '#incidents',
      icon: Siren,
      count: active.length,
      urgent: active.some((incident) => incident.severity === 'critical'),
    },
    { label: 'Hospital Network', href: '#hospitals', icon: Hospital },
    {
      label: 'Ambulances',
      href: '#ambulances',
      icon: Ambulance,
      count: state.ambulances.filter((ambulance) => ambulance.status === 'available').length,
    },
    { label: 'Audit Logs', href: '#audit', icon: FileClock },
    { label: 'Analytics', href: '#analytics', icon: BarChart3 },
  ].map((item) => ({ ...item, active: item.href === hash }))

  return (
    <div className="flex min-h-dvh bg-background">
      <SidebarNav
        items={navItems}
        surface="Dispatch"
        className="sticky top-0 hidden h-dvh lg:flex"
        footer={
          <div className="flex flex-col gap-2 rounded-md border border-sidebar-border p-3 text-xs">
            <span className="font-semibold text-sidebar-accent-foreground">
              {snapshot.dispatcher.console} · {snapshot.dispatcher.sector}
            </span>
            <LiveIndicator
              label={source.mode === 'demo' ? 'Demo feed' : source.connection === 'live' ? 'Server feed' : 'Reconnecting'}
              tone={source.connection === 'live' ? 'primary' : 'emergency'}
              className="text-sidebar-foreground"
            />
          </div>
        }
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <DispatcherTopBar
          dispatcher={snapshot.dispatcher}
          now={state.now}
          notifications={notifications}
          onOpenIncident={openIncident}
        />

        <nav aria-label="Dispatch sections" className="border-b border-border bg-card lg:hidden">
          <ul className="flex gap-1 overflow-x-auto px-3 py-2">
            {navItems.map((item) => (
              <li key={item.href}>
                <a
                  href={item.href}
                  aria-current={item.active ? 'page' : undefined}
                  className={cn(
                    'flex h-9 items-center gap-2 rounded-md px-3 text-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-muted',
                    item.active && 'bg-secondary text-secondary-foreground',
                  )}
                >
                  <item.icon className="size-4" aria-hidden />
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <main className="flex flex-col gap-4 p-3 md:gap-5 md:p-5">
          <DemoNotice mode={source.mode} />
          <OverviewMetrics state={state} />

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <OperationsMap
              className="xl:col-span-8"
              incidents={state.incidents}
              hospitals={state.hospitals}
              ambulances={state.ambulances}
              selectedId={selected?.id ?? ''}
              onSelect={select}
            />
            <IncidentQueue
              className="xl:col-span-4"
              incidents={state.incidents}
              selectedId={selected?.id ?? ''}
              now={state.now}
              onSelect={select}
            />
          </div>

          {selected ? (
          <>
          <div className="flex items-center gap-2 pt-2">
            <Activity className="size-4 text-primary" aria-hidden />
            <h2 className="text-base font-bold">
              Working on <span className="font-mono">{selected.id}</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-12">
            <div className="flex min-w-0 flex-col gap-4 xl:col-span-5">
              <IncidentDetail incident={selected} now={state.now} onCommand={runCommand} />
              <AmbulanceCoordination
                incident={selected}
                ambulances={state.ambulances}
                hospitals={state.hospitals}
                onCommand={runCommand}
              />
            </div>
            <div className="flex min-w-0 flex-col gap-4 xl:col-span-7">
              <HospitalMatching incident={selected} rankings={rankings} onCommand={runCommand} />
              <AcceptanceMonitor
                incident={selected}
                incidents={state.incidents}
                hospitals={state.hospitals}
                now={state.now}
                autoFallback={state.autoFallback}
                onAutoFallbackChange={(enabled) => runCommand({ type: 'set_auto_fallback', enabled })}
                onSelect={select}
                onCommand={runCommand}
              />
              <AuditTimeline incident={selected} />
            </div>
          </div>
          </>
          ) : (
            <p className="rounded-lg border border-border bg-card p-5 text-sm leading-relaxed text-muted-foreground">
              No incidents yet. New citizen reports will appear here automatically.
            </p>
          )}

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <HospitalNetwork hospitals={state.hospitals} incidents={state.incidents} />
            <FleetTable ambulances={state.ambulances} incidents={state.incidents} />
          </div>

          <ShiftAnalytics incidents={state.incidents} hospitals={state.hospitals} />
        </main>
      </div>
    </div>
  )
}
