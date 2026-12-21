'use client'

import { Phone } from 'lucide-react'
import Link from 'next/link'
import { LoaderCircle } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'
import { LogoMark } from '@/components/resq/logo'
import { ThemeToggle } from '@/components/resq/theme-toggle'
import { useDispatchSource } from '@/lib/dispatch/client'
import type { DispatchMode } from '@/lib/dispatch/config'
import type { DispatchSnapshot } from '@/lib/dispatch/types'
import { ReportForm } from './report-form'
import { TrackingView } from './tracking-view'

const ACTIVE_REPORT_KEY = 'resqroute.citizen.active-report'

const activeListeners = new Set<() => void>()

function readActiveReport() {
  try {
    return window.localStorage.getItem(ACTIVE_REPORT_KEY)
  } catch {
    return null
  }
}

function setActiveReport(key: string | null) {
  try {
    if (key) window.localStorage.setItem(ACTIVE_REPORT_KEY, key)
    else window.localStorage.removeItem(ACTIVE_REPORT_KEY)
  } catch {
    // Storage blocked: tracking still works until the tab is closed.
  }
  for (const listener of activeListeners) listener()
}

function subscribeActive(listener: () => void) {
  activeListeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    activeListeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

export function CitizenApp({ snapshot }: { snapshot: DispatchSnapshot }) {
  const storedKey = useSyncExternalStore(subscribeActive, readActiveReport, () => null)
  const [sessionKey, setSessionKey] = useState<string | null>(null)
  const activeKey = sessionKey ?? storedKey
  const source = useDispatchSource(snapshot, { scope: 'citizen', tracking: Boolean(activeKey) })
  const { state } = source

  const incident = activeKey ? state.incidents.find((item) => item.reportKey === activeKey) : undefined

  const handleSubmitted = (reportKey: string) => {
    setSessionKey(reportKey)
    setActiveReport(reportKey)
  }

  const handleNewReport = () => {
    setSessionKey(null)
    setActiveReport(null)
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-2xl items-center justify-between gap-3 px-4">
          <Link href="/" className="flex items-center gap-2 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            <LogoMark className="size-7" />
            <span className="text-base font-extrabold tracking-tight">
              ResQ<span className="text-primary">Route</span>
            </span>
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <div className="border-b border-emergency/30 bg-emergency-subtle">
        <p className="mx-auto flex w-full max-w-2xl items-center gap-2 px-4 py-2 text-sm leading-relaxed text-emergency-strong">
          <Phone className="size-4 shrink-0" aria-hidden />
          <span>
            {'If someone\u2019s life is in danger, call '}
            <a href="tel:112" className="font-bold underline underline-offset-2">
              112
            </a>
            {source.mode === 'demo'
              ? ' now. This demo does not contact real services.'
              : ' now. This test system does not contact real emergency services.'}
          </span>
        </p>
      </div>

      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-4 py-6">
        {incident ? (
          <TrackingView state={state} incident={incident} onNewReport={handleNewReport} />
        ) : activeKey && !source.loaded ? (
          <TrackingPending />
        ) : activeKey && sessionKey === null ? (
          <TrackingMissing mode={source.mode} onNewReport={handleNewReport} />
        ) : (
          <ReportForm state={state} send={source.send} onSubmitted={handleSubmitted} />
        )}
      </main>
    </div>
  )
}

function TrackingPending() {
  return (
    <section aria-live="polite" className="flex items-center gap-3 rounded-lg border border-border bg-card p-5">
      <LoaderCircle className="size-5 animate-spin text-primary" aria-hidden />
      <p className="text-sm font-semibold">Report received. Loading live updates{'\u2026'}</p>
    </section>
  )
}

function TrackingMissing({ mode, onNewReport }: { mode: DispatchMode; onNewReport: () => void }) {
  return (
    <section className="flex flex-col items-start gap-3 rounded-lg border border-border bg-card p-5">
      <h1 className="text-lg font-bold">We couldn&apos;t find your report</h1>
      <p className="text-sm leading-relaxed text-muted-foreground">
        {mode === 'demo'
          ? 'The demo data was reset, so this report is no longer being tracked.'
          : 'This report is no longer available on this device.'}
      </p>
      <button
        type="button"
        onClick={onNewReport}
        className="text-sm font-semibold text-primary underline underline-offset-2"
      >
        Start a new report
      </button>
    </section>
  )
}
