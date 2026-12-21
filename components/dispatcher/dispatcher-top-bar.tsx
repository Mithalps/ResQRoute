'use client'

import { Bell, ChevronDown, LogOut, Settings, UserRound } from 'lucide-react'
import { LogoMark } from '@/components/resq/logo'
import { LiveIndicator } from '@/components/resq/status-badge'
import { ThemeToggle } from '@/components/resq/theme-toggle'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatClock } from '@/lib/dispatch/format'
import type { DispatcherIdentity } from '@/lib/dispatch/types'
import { cn } from '@/lib/utils'
import type { Tone } from './panel'

export type DispatchNotification = {
  id: string
  incidentId: string
  title: string
  detail: string
  tone: Tone
}

const toneDot = {
  emergency: 'bg-emergency',
  warning: 'bg-warning',
  success: 'bg-success',
  info: 'bg-info',
  neutral: 'bg-neutral',
} as const

type DispatcherTopBarProps = {
  dispatcher: DispatcherIdentity
  now: number
  notifications: DispatchNotification[]
  onOpenIncident: (incidentId: string) => void
}

export function DispatcherTopBar({ dispatcher, now, notifications, onOpenIncident }: DispatcherTopBarProps) {
  const urgent = notifications.filter((item) => item.tone === 'emergency').length

  return (
    <header className="sticky top-0 z-30 flex min-h-14 flex-wrap items-center justify-between gap-3 border-b border-border bg-card/95 px-4 py-2 backdrop-blur md:px-6">
      <div className="flex min-w-0 items-center gap-4">
        <span className="flex items-center gap-2 lg:hidden">
          <LogoMark className="size-7" />
          <span className="text-base font-extrabold tracking-tight">
            ResQ<span className="text-primary">Route</span>
          </span>
        </span>
        <h1 className="hidden text-base font-bold lg:block">Dispatch command centre</h1>
        <span className="hidden items-center gap-2 font-mono text-sm font-semibold tabular-nums sm:flex">
          <span className="sr-only">Simulation clock</span>
          {formatClock(now)}
          <span className="text-xs font-medium text-muted-foreground">UTC</span>
        </span>
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                className="hidden rounded-md px-2 py-1 outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring md:flex"
              />
            }
          >
            <LiveIndicator label="Simulation running" tone="primary" />
          </TooltipTrigger>
          <TooltipContent>Local demo engine. Not connected to a live emergency network.</TooltipContent>
        </Tooltip>
      </div>

      <div className="flex items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications, ${notifications.length} items`} />
            }
          >
            <Bell aria-hidden />
            {notifications.length > 0 ? (
              <span
                aria-hidden
                className={cn(
                  'absolute top-1 right-1 flex min-w-4 items-center justify-center rounded-sm px-1 font-mono text-[0.625rem] leading-4 font-semibold',
                  urgent > 0 ? 'bg-emergency text-emergency-foreground' : 'bg-primary text-primary-foreground',
                )}
              >
                {notifications.length}
              </span>
            ) : null}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-80">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Notification centre</DropdownMenuLabel>
              {notifications.length === 0 ? (
                <p className="px-2 py-3 text-sm text-muted-foreground">Nothing needs attention.</p>
              ) : (
                notifications.map((item) => (
                  <DropdownMenuItem key={item.id} onClick={() => onOpenIncident(item.incidentId)} className="items-start gap-2.5 py-2">
                    <span aria-hidden className={cn('mt-1.5 size-2 shrink-0 rounded-full', toneDot[item.tone])} />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-sm font-semibold">{item.title}</span>
                      <span className="text-xs text-muted-foreground">{item.detail}</span>
                    </span>
                  </DropdownMenuItem>
                ))
              )}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <ThemeToggle />

        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="ghost" className="h-10 gap-2 px-2" aria-label={`Profile menu for ${dispatcher.name}`} />}
          >
            <span aria-hidden className="flex size-7 items-center justify-center rounded-full bg-navy text-xs font-bold text-navy-foreground">
              {dispatcher.initials}
            </span>
            <span className="hidden flex-col items-start leading-tight md:flex">
              <span className="text-sm font-semibold">{dispatcher.name}</span>
              <span className="text-xs font-normal text-muted-foreground">
                {dispatcher.console} · {dispatcher.sector}
              </span>
            </span>
            <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuGroup>
              <DropdownMenuLabel>
                {dispatcher.role} · {dispatcher.id}
              </DropdownMenuLabel>
              <DropdownMenuItem>
                <UserRound aria-hidden />
                Profile
              </DropdownMenuItem>
              <DropdownMenuItem>
                <Settings aria-hidden />
                Console settings
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem>
              <LogOut aria-hidden />
              End shift
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}
