'use client'

import { LogoMark } from '@/components/resq/logo'
import { LiveIndicator } from '@/components/resq/status-badge'
import { ThemeToggle } from '@/components/resq/theme-toggle'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { DispatchMode } from '@/lib/dispatch/config'
import { formatClock } from '@/lib/dispatch/format'
import type { HospitalStaff } from '@/lib/dispatch/hospital'
import type { Hospital } from '@/lib/dispatch/types'

type HospitalTopBarProps = {
  now: number
  hospitals: Hospital[]
  hospitalId: string
  staff: HospitalStaff
  mode?: DispatchMode
  /** Demo only. Without it the hospital is fixed by the signed-in account. */
  onHospitalChange?: (hospitalId: string) => void
}

export function HospitalTopBar({ now, hospitals, hospitalId, staff, mode = 'demo', onHospitalChange }: HospitalTopBarProps) {
  const current = hospitals.find((item) => item.id === hospitalId)
  return (
    <header className="sticky top-0 z-30 flex min-h-14 flex-wrap items-center justify-between gap-3 border-b border-border bg-card/95 px-4 py-2 backdrop-blur md:px-6">
      <div className="flex min-w-0 items-center gap-4">
        <span className="flex items-center gap-2 lg:hidden">
          <LogoMark className="size-7" />
          <span className="text-base font-extrabold tracking-tight">
            ResQ<span className="text-primary">Route</span>
          </span>
        </span>
        <h1 className="hidden text-base font-bold lg:block">Hospital acceptance console</h1>
        <span className="hidden items-center gap-2 font-mono text-sm font-semibold tabular-nums sm:flex">
          <span className="sr-only">{mode === 'demo' ? 'Simulation clock' : 'Server clock'}</span>
          {formatClock(now)}
          <span className="text-xs font-medium text-muted-foreground">UTC</span>
        </span>
        <LiveIndicator label={mode === 'demo' ? 'Simulation running' : 'Server time'} tone="primary" className="hidden md:inline-flex" />
      </div>

      <div className="flex items-center gap-2">
        {onHospitalChange ? (
        <div className="flex items-center gap-2">
          <span id="viewing-as-label" className="hidden text-xs font-semibold text-muted-foreground xl:inline">
            Viewing as
          </span>
          <Select value={hospitalId} onValueChange={(value) => value && onHospitalChange(value as string)}>
            <SelectTrigger size="sm" aria-labelledby="viewing-as-label" aria-label="Viewing as hospital" className="max-w-44 sm:max-w-none">
              <SelectValue>{(value: string) => hospitals.find((item) => item.id === value)?.shortName ?? value}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {hospitals.map((hospital) => (
                <SelectItem key={hospital.id} value={hospital.id}>
                  {hospital.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        ) : (
          <span className="max-w-44 truncate text-sm font-semibold sm:max-w-none">{current?.shortName ?? hospitalId}</span>
        )}
        <ThemeToggle />
        <span className="flex items-center gap-2">
          <span
            aria-hidden
            className="flex size-9 items-center justify-center rounded-full bg-navy font-mono text-xs font-semibold text-navy-foreground"
          >
            {staff.initials}
          </span>
          <span className="hidden flex-col leading-tight md:flex">
            <span className="text-sm font-semibold">{staff.name}</span>
            <span className="text-xs text-muted-foreground">{staff.role}</span>
          </span>
          <span className="sr-only md:hidden">
            Signed in as {staff.name}, {staff.role}
          </span>
        </span>
      </div>
    </header>
  )
}
