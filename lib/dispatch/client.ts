'use client'

/**
 * The one data-source hook every console uses. Components read `state` and call
 * `send(command)`; they never know whether the command ran in the local demo
 * reducer or on the backend.
 *
 * - Demo: wraps the localStorage-shared reducer, runs the accelerated simulation
 *   clock, and reports rejections using the same validation the reducer enforces.
 * - HTTP: polls the BFF for the caller's scoped server state, sends commands to the
 *   BFF, uses server wall-clock time, and never runs a local reducer or simulation.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import { DISPATCH_MODE, HTTP_REFRESH_MS, type DispatchMode } from './config'
import {
  BFF_ENDPOINTS,
  CSRF_HEADER,
  toWireCommand,
  type ApiError,
  type CommandResult,
  type StateResponse,
} from './contracts'
import { useSharedDispatchState } from './store'
import type { DispatchCommand, DispatchSnapshot } from './types'
import { createInitialState, dispatchReducer, validateHospitalResponse, type DispatchState } from './workflow'

export type DataScope = 'citizen' | 'dispatcher' | 'hospital'

export type DispatchSource = {
  mode: DispatchMode
  state: DispatchState
  /** False only in HTTP mode before the first server response arrives. */
  loaded: boolean
  connection: 'live' | 'reconnecting'
  send: (command: DispatchCommand) => Promise<CommandResult>
  /** Local simulation controls. Present only in demo mode. */
  demo: { advanceBy: (seconds: number) => void } | null
}

export type SourceOptions = {
  scope: DataScope
  /** Demo only: how one simulation step advances state. Defaults to a plain clock tick. */
  demoStep?: (state: DispatchState, seconds: number) => DispatchState
  /** Citizen only: whether this device has an active report to track. */
  tracking?: boolean
}

const defaultStep = (state: DispatchState, seconds: number) => dispatchReducer(state, { type: 'tick', seconds })

function demoOutcome(before: DispatchState, after: DispatchState, command: DispatchCommand): CommandResult {
  if (command.type === 'hospital_response') {
    const verdict = validateHospitalResponse(before, command)
    return verdict.ok ? { ok: true, serverTime: before.now } : { ok: false, code: verdict.code, message: verdict.message }
  }
  if (command.type === 'report_incident' || after !== before) return { ok: true, serverTime: before.now }
  return { ok: false, code: 'not_applicable', message: 'This action no longer applies to the incident\u2019s current state.' }
}

function useDemoSource(snapshot: DispatchSnapshot, { demoStep = defaultStep }: SourceOptions): DispatchSource {
  const { state, update, advance } = useSharedDispatchState(snapshot)
  const step = useRef(demoStep)
  useEffect(() => {
    step.current = demoStep
  })

  useEffect(() => {
    const timer = window.setInterval(() => advance((current, seconds) => step.current(current, seconds)), 1000)
    return () => window.clearInterval(timer)
  }, [advance])

  const send = useCallback(
    async (command: DispatchCommand) => {
      let result: CommandResult = { ok: true, serverTime: Date.now() }
      update((current) => {
        const next = dispatchReducer(current, command)
        result = demoOutcome(current, next, command)
        return next
      })
      return result
    },
    [update],
  )

  const demo = useMemo(
    () => ({ advanceBy: (seconds: number) => update((current) => step.current(current, seconds)) }),
    [update],
  )

  return { mode: 'demo', state, loaded: true, connection: 'live', send, demo }
}

type Received = StateResponse & { receivedAt: number }

class RequestError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiError,
  ) {
    super(body.message)
  }
}

async function fetchState(url: string): Promise<Received> {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' })
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    throw new RequestError(response.status, body ?? { code: 'backend_unavailable', message: `HTTP ${response.status}` })
  }
  return { ...(body as StateResponse), receivedAt: Date.now() }
}

async function postJson(url: string, payload: unknown): Promise<CommandResult> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', [CSRF_HEADER]: '1' },
      body: JSON.stringify(payload),
    })
    const body = (await response.json().catch(() => null)) as (Partial<ApiError> & { serverTime?: number; ok?: boolean }) | null
    if (response.ok && body?.ok !== false) return { ok: true, serverTime: body?.serverTime ?? Date.now() }
    return {
      ok: false,
      code: body?.code ?? (response.status === 401 ? 'unauthorized' : 'backend_unavailable'),
      message: body?.message ?? `The server rejected the request (HTTP ${response.status}).`,
    }
  } catch {
    return { ok: false, code: 'backend_unavailable', message: 'The ResQRoute backend could not be reached. Nothing was sent.' }
  }
}

function useHttpSource(snapshot: DispatchSnapshot, { scope, tracking = false }: SourceOptions): DispatchSource {
  const key = scope === 'citizen' ? (tracking ? BFF_ENDPOINTS.tracking : null) : BFF_ENDPOINTS.state
  const { data, error, mutate } = useSWR<Received>(key, fetchState, {
    refreshInterval: HTTP_REFRESH_MS,
    revalidateOnFocus: true,
    keepPreviousData: true,
    shouldRetryOnError: true,
  })

  const [wallClock, setWallClock] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setWallClock(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const base = data?.snapshot ?? snapshot
  const autoFallback = data?.autoFallback ?? true
  const offset = data ? data.serverTime - data.receivedAt : 0
  const derived = useMemo(() => ({ ...createInitialState(base), autoFallback }), [base, autoFallback])
  const state = useMemo(() => ({ ...derived, now: wallClock + offset }), [derived, wallClock, offset])

  const send = useCallback(
    async (command: DispatchCommand) => {
      const result =
        command.type === 'report_incident'
          ? await postJson(BFF_ENDPOINTS.reports, { reportKey: command.reportKey, report: command.report })
          : await postJson(BFF_ENDPOINTS.commands, toWireCommand(command))
      if (key) void mutate()
      return result
    },
    [key, mutate],
  )

  return {
    mode: 'http',
    state,
    loaded: key === null || data !== undefined,
    connection: error ? 'reconnecting' : 'live',
    send,
    demo: null,
  }
}

/** Chosen once per build from `NEXT_PUBLIC_RESQ_MODE`, so the hook identity is stable across renders. */
export const useDispatchSource: (snapshot: DispatchSnapshot, options: SourceOptions) => DispatchSource =
  DISPATCH_MODE === 'http' ? useHttpSource : useDemoSource
