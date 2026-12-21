import type { GeoPoint } from './types'

const pad = (value: number) => String(value).padStart(2, '0')

/** Simulation clock is rendered in UTC so server and client output always match. */
export function formatClock(ms: number, withSeconds = true) {
  const date = new Date(ms)
  const base = `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`
  return withSeconds ? `${base}:${pad(date.getUTCSeconds())}` : base
}

export function formatCountdown(totalSeconds: number) {
  const safe = Math.max(0, Math.round(totalSeconds))
  return `${pad(Math.floor(safe / 60))}:${pad(safe % 60)}`
}

export function formatElapsed(fromMs: number, nowMs: number) {
  const seconds = Math.max(0, Math.round((nowMs - fromMs) / 1000))
  if (seconds < 60) return `${seconds}s ago`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min ago`
}

export function formatGps({ lat, lng }: GeoPoint) {
  const latLabel = `${Math.abs(lat).toFixed(5)}° ${lat >= 0 ? 'N' : 'S'}`
  const lngLabel = `${Math.abs(lng).toFixed(5)}° ${lng >= 0 ? 'E' : 'W'}`
  return `${latLabel}, ${lngLabel}`
}
