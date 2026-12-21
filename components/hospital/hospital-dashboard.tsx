'use client'

import { Ambulance, BellRing, FileClock, FlaskConical, LayoutDashboard } from 'lucide-react'
import { useMemo, useState, useSyncExternalStore } from 'react'
import { DemoNotice } from '@/components/dispatcher/demo-notice'
import { SidebarNav, type NavItem } from '@/components/resq/navigation'
import { LiveIndicator } from '@/components/resq/status-badge'
import { useDispatchSource } from '@/lib/dispatch/client'
import {
  DEFAULT_HOSPITAL_ID,
  completedHandovers,
  hospitalActivity,
  hospitalOffers,
  inboundPatients,
  staffFor,
  type HospitalOfferEntry,
} from '@/lib/dispatch/hospital'
import { simulateNetwork } from '@/lib/dispatch/simulation'
import type { DispatchCommand, DispatchSnapshot } from '@/lib/dispatch/types'
import { dispatchReducer, type DispatchState } from '@/lib/dispatch/workflow'
import { cn } from '@/lib/utils'
import { DemoControls } from './demo-controls'
import { HospitalActivity } from './hospital-activity'
import { HospitalOverview } from './hospital-overview'
import { HospitalTopBar } from './hospital-top-bar'
import { InboundAmbulances } from './inbound-ambulances'
import { IncomingOffers, type ResponseNotice } from './incoming-offers'

/** Demo only: advances the shared engine, then lets the simulated network act through ordinary commands. */
function advanceDemoClock(state: DispatchState, seconds: number, operatorId: string, simulate: boolean): DispatchState {
  let next = dispatchReducer(state, { type: 'tick', seconds })
  if (simulate) {
    for (const command of simulateNetwork(next, operatorId)) next = dispatchReducer(next, command)
  }
  return next
}

function subscribeHash(callback: () => void) {
  window.addEventListener('hashchange', callback)
  return () => window.removeEventListener('hashchange', callback)
}

function useHash() {
  return useSyncExternalStore(
    subscribeHash,
    () => window.location.hash || '#capacity',
    () => '#capacity',
  )
}

export function HospitalDashboard({ snapshot }: { snapshot: DispatchSnapshot }) {
  const viewer = snapshot.viewer
  const [selectedHospitalId, setHospitalId] = useState(DEFAULT_HOSPITAL_ID)
  /** In HTTP mode the hospital is fixed by the signed-in account; only the demo can switch. */
  const hospitalId = viewer?.hospitalId ?? selectedHospitalId
  const [simulate, setSimulate] = useState(true)
  const [notice, setNotice] = useState<ResponseNotice | null>(null)
  const hash = useHash()

  const source = useDispatchSource(snapshot, {
    scope: 'hospital',
    demoStep: (current, seconds) => advanceDemoClock(current, seconds, hospitalId, simulate),
  })
  const { state } = source

  const hospital = state.hospitals.find((item) => item.id === hospitalId) ?? state.hospitals[0]
  const staff = viewer ? { name: viewer.displayName, initials: viewer.initials, role: viewer.roleLabel } : staffFor(hospital.id)
  const offers = useMemo(() => hospitalOffers(state, hospital.id), [state, hospital.id])
  const inbound = useMemo(() => inboundPatients(state, hospital.id), [state, hospital.id])
  const completed = useMemo(() => completedHandovers(state, hospital.id), [state, hospital.id])
  const activity = useMemo(() => hospitalActivity(state, hospital.id), [state, hospital.id])
  const pendingCount = offers.filter((entry) => entry.view === 'pending').length
  const lateTarget = offers.find((entry) => entry.view !== 'pending' && entry.view !== 'accepted')

  function send(command: DispatchCommand) {
    void source.send(command)
  }

  async function respond(entry: HospitalOfferEntry, response: 'accepted' | 'declined', reason?: string) {
    const result = await source.send({
      type: 'hospital_response',
      incidentId: entry.incident.id,
      offerId: entry.offer.id,
      hospitalId: hospital.id,
      response,
      reason,
      respondedBy: staff.name,
    })

    if (!result.ok) {
      const audited = result.code !== 'backend_unavailable' && result.code !== 'invalid_command'
      setNotice({
        tone: 'emergency',
        title: response === 'accepted' ? `Acceptance rejected for ${entry.incident.id}` : `Response rejected for ${entry.incident.id}`,
        message: audited ? `${result.message} The attempt has been recorded in the audit log.` : result.message,
      })
      return
    }
    setNotice(
      response === 'accepted'
        ? {
            tone: 'success',
            title: `${entry.incident.id} accepted`,
            message: 'You are the confirmed destination. The patient now appears under confirmed inbound patients.',
          }
        : {
            tone: 'info',
            title: `${entry.incident.id} declined`,
            message: `Reason recorded: ${reason}. Dispatch fallback has been notified.`,
          },
    )
  }

  function changeHospital(nextId: string) {
    setHospitalId(nextId)
    setNotice(null)
  }

  const navItems: NavItem[] = [
    { label: 'Overview', href: '#capacity', icon: LayoutDashboard },
    { label: 'Incoming offers', href: '#offers', icon: BellRing, count: pendingCount, urgent: pendingCount > 0 },
    { label: 'Inbound patients', href: '#inbound', icon: Ambulance, count: inbound.length },
    { label: 'Activity log', href: '#activity', icon: FileClock },
    ...(source.demo ? [{ label: 'Demo controls', href: '#demo', icon: FlaskConical }] : []),
  ].map((item) => ({ ...item, active: item.href === hash }))

  return (
    <div className="flex min-h-dvh bg-background">
      <SidebarNav
        items={navItems}
        surface="Hospital"
        className="sticky top-0 hidden h-dvh lg:flex"
        footer={
          <div className="flex flex-col gap-2 rounded-md border border-sidebar-border p-3 text-xs">
            <span className="font-semibold text-sidebar-accent-foreground">{hospital.shortName} · Emergency department</span>
            <LiveIndicator
              label={source.mode === 'demo' ? 'Demo feed' : source.connection === 'live' ? 'Server feed' : 'Reconnecting'}
              tone={source.connection === 'live' ? 'primary' : 'emergency'}
              className="text-sidebar-foreground"
            />
          </div>
        }
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <HospitalTopBar
          now={state.now}
          hospitals={state.hospitals}
          hospitalId={hospital.id}
          staff={staff}
          mode={source.mode}
          onHospitalChange={source.demo ? changeHospital : undefined}
        />

        <nav aria-label="Hospital sections" className="border-b border-border bg-card lg:hidden">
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
                  {item.count ? (
                    <span
                      className={cn(
                        'rounded-full px-1.5 font-mono text-xs font-semibold',
                        item.urgent ? 'bg-emergency text-emergency-foreground' : 'bg-muted text-foreground',
                      )}
                    >
                      {item.count}
                    </span>
                  ) : null}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <main className="flex flex-col gap-4 p-3 md:gap-5 md:p-5">
          <DemoNotice mode={source.mode} />
          <HospitalOverview hospital={hospital} staff={staff} pendingCount={pendingCount} inboundCount={inbound.length} />

          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-12">
            <div className="flex min-w-0 flex-col gap-4 xl:col-span-7">
              <IncomingOffers
                hospital={hospital}
                entries={offers}
                now={state.now}
                notice={notice}
                onDismissNotice={() => setNotice(null)}
                onAccept={(entry) => respond(entry, 'accepted')}
                onDecline={(entry, reason) => respond(entry, 'declined', reason)}
              />
            </div>
            <div className="flex min-w-0 flex-col gap-4 xl:col-span-5">
              <InboundAmbulances
                hospitalId={hospital.id}
                inbound={inbound}
                completed={completed}
                onConfirmArrival={(incidentId) =>
                  send({ type: 'confirm_arrival', incidentId, hospitalId: hospital.id, respondedBy: staff.name })
                }
                onConfirmHandover={(incidentId) =>
                  send({ type: 'confirm_handover', incidentId, hospitalId: hospital.id, respondedBy: staff.name })
                }
              />
              {source.demo ? (
                <DemoControls
                  simulate={simulate}
                  onSimulateChange={setSimulate}
                  onSkip={(seconds) => source.demo?.advanceBy(seconds)}
                  lateTargetLabel={lateTarget ? `${lateTarget.incident.id} (${lateTarget.view.replace('_', ' ')})` : undefined}
                  onTestLateAcceptance={() => lateTarget && void respond(lateTarget, 'accepted')}
                />
              ) : null}
            </div>
          </div>

          <HospitalActivity events={activity} />
        </main>
      </div>
    </div>
  )
}
