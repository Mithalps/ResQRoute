'use client'

/**
 * Demo-only shared state for the Citizen, Dispatcher and Hospital consoles.
 *
 * There is one `DispatchState`. Every change goes through the shared `dispatchReducer`
 * and is written to this browser's localStorage, which other open tabs of the same
 * browser observe through the `storage` event. This lets the three interfaces show
 * consistent incident states in a single-browser demonstration.
 *
 * It is NOT a backend: state never leaves this browser, other devices and browsers do
 * not see it, and simultaneous writes from two tabs are last-write-wins. A live system
 * would send the same `DispatchCommand`s to the server through `DispatchApi`.
 */
import { useCallback, useSyncExternalStore } from 'react'
import type { DispatchSnapshot } from './types'
import { createInitialState, type DispatchState } from './workflow'

const STORAGE_KEY = 'resqroute.demo-state.v1'
const MAX_CATCH_UP_MS = 5000

type Stored = { wallAt: number; state: DispatchState }

const listeners = new Set<() => void>()
let memory: Stored | null = null
let memoryRaw: string | null = null
let serverState: DispatchState | null = null

function storage() {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

function read(): Stored | null {
  const store = storage()
  if (!store) return memory
  const raw = store.getItem(STORAGE_KEY)
  if (raw === memoryRaw) return memory
  try {
    const parsed = raw ? (JSON.parse(raw) as Stored) : null
    memory = parsed && Array.isArray(parsed.state?.incidents) ? parsed : null
  } catch {
    memory = null
  }
  memoryRaw = raw
  return memory
}

function write(next: Stored) {
  memory = next
  memoryRaw = JSON.stringify(next)
  try {
    storage()?.setItem(STORAGE_KEY, memoryRaw)
  } catch {
    // Storage full or blocked: keep working in this tab only.
  }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) listener()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

function initialFor(snapshot: DispatchSnapshot) {
  serverState ??= createInitialState(snapshot)
  return serverState
}

function current(snapshot: DispatchSnapshot): Stored {
  return read() ?? { wallAt: Date.now(), state: initialFor(snapshot) }
}

/**
 * Subscribes to the shared demo state.
 * - `update` applies a pure transition to the latest stored state.
 * - `advance` moves the simulation clock by the real time elapsed since the last advance
 *   by any tab, so several open tabs do not speed the clock up.
 */
export function useSharedDispatchState(snapshot: DispatchSnapshot) {
  const state = useSyncExternalStore(
    subscribe,
    () => read()?.state ?? initialFor(snapshot),
    () => initialFor(snapshot),
  )

  const update = useCallback(
    (transition: (state: DispatchState) => DispatchState) => {
      const latest = current(snapshot)
      const next = transition(latest.state)
      if (next !== latest.state || !read()) write({ wallAt: latest.wallAt, state: next })
    },
    [snapshot],
  )

  const advance = useCallback(
    (transition: (state: DispatchState, seconds: number) => DispatchState) => {
      const latest = current(snapshot)
      const now = Date.now()
      const elapsed = Math.min(MAX_CATCH_UP_MS, Math.max(0, now - latest.wallAt))
      write({ wallAt: now, state: elapsed > 0 ? transition(latest.state, elapsed / 1000) : latest.state })
    },
    [snapshot],
  )

  return { state, update, advance }
}

/** Clears the shared demo state in every open tab of this browser. */
export function resetSharedDispatchState(snapshot: DispatchSnapshot) {
  serverState = null
  write({ wallAt: Date.now(), state: initialFor(snapshot) })
}
