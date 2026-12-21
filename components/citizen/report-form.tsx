'use client'

import { Crosshair, LoaderCircle, Send } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { FormField } from '@/components/resq/form-field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  ACCIDENT_TYPES,
  DEMO_CENTRE,
  DEMO_LANDMARKS,
  INJURED_OPTIONS,
  OBSERVATIONS,
  approximatePosition,
  gpsToMapPoint,
  isInDemoArea,
  mapPointToGps,
} from '@/lib/dispatch/citizen'
import { formatGps } from '@/lib/dispatch/format'
import type { AccidentType, CitizenReport, GeoPoint, InjuredEstimate, InjuryObservation, MapPoint } from '@/lib/dispatch/types'
import type { CommandResult } from '@/lib/dispatch/contracts'
import type { DispatchCommand } from '@/lib/dispatch/types'
import type { DispatchState } from '@/lib/dispatch/workflow'
import { cn } from '@/lib/utils'
import { LocationMap } from './location-map'

type Location = {
  address: string
  position: MapPoint
  gps?: GeoPoint
  method: CitizenReport['locationMethod']
  note?: string
}

type ReportFormProps = {
  state: DispatchState
  send: (command: DispatchCommand) => Promise<CommandResult>
  onSubmitted: (reportKey: string) => void
}

const chip =
  'inline-flex min-h-11 items-center justify-center rounded-md border px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'
const chipOff = 'border-border bg-card text-foreground hover:bg-muted'
const chipOn = 'border-primary bg-primary text-primary-foreground'

function newReportKey() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `rk-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export function ReportForm({ state, send, onSubmitted }: ReportFormProps) {
  const [accidentType, setAccidentType] = useState<AccidentType | null>(null)
  const [injured, setInjured] = useState<InjuredEstimate>('unknown')
  const [observations, setObservations] = useState<InjuryObservation[]>([])
  const [location, setLocation] = useState<Location | null>(null)
  const [manualAddress, setManualAddress] = useState('')
  const [notes, setNotes] = useState('')
  const [phone, setPhone] = useState('')
  const [locating, setLocating] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errors, setErrors] = useState<{ type?: string; location?: string; phone?: string; submit?: string }>({})
  const reportKey = useRef<string | null>(null)

  const toggleObservation = (id: InjuryObservation) =>
    setObservations((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id)
      if (id === 'walking_talking') return ['walking_talking']
      return [...current.filter((item) => item !== 'walking_talking'), id]
    })

  const useDeviceLocation = () => {
    if (!('geolocation' in navigator)) {
      setErrors((e) => ({ ...e, location: 'Location is not available on this device. Pick a landmark or type the address.' }))
      return
    }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false)
        const gps = { lat: Number(coords.latitude.toFixed(5)), lng: Number(coords.longitude.toFixed(5)) }
        const inside = isInDemoArea(gps)
        setLocation({
          address: `Device location (${formatGps(gps)})`,
          gps,
          position: inside ? gpsToMapPoint(gps) : DEMO_CENTRE,
          method: 'device',
          note: inside ? undefined : 'You are outside the demo area, so the pin is placed at the centre of the demo map.',
        })
        setErrors((e) => ({ ...e, location: undefined }))
      },
      () => {
        setLocating(false)
        setErrors((e) => ({ ...e, location: 'We couldn\u2019t get your location. Pick a landmark or type the address.' }))
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    )
  }

  const chooseLandmark = (id: string) => {
    const landmark = DEMO_LANDMARKS.find((item) => item.id === id)
    if (!landmark) return
    setLocation({ address: landmark.label, position: landmark.position, gps: mapPointToGps(landmark.position), method: 'landmark' })
    setManualAddress('')
    setErrors((e) => ({ ...e, location: undefined }))
  }

  const onManualChange = (value: string) => {
    setManualAddress(value)
    if (value.trim().length >= 4) {
      const position = approximatePosition(value)
      setLocation({ address: value.trim(), position, gps: mapPointToGps(position), method: 'manual' })
      setErrors((e) => ({ ...e, location: undefined }))
    } else if (location?.method === 'manual') {
      setLocation(null)
    }
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting) return

    const nextErrors: typeof errors = {}
    if (!accidentType) nextErrors.type = 'Choose what happened.'
    if (!location) nextErrors.location = 'Tell us where the accident is.'
    if (phone && !/^[+\d][\d\s-]{6,19}$/.test(phone.trim())) nextErrors.phone = 'Enter a valid phone number or leave it empty.'
    setErrors(nextErrors)
    if (!accidentType || !location || nextErrors.phone) return

    setSubmitting(true)
    reportKey.current ??= newReportKey()
    const key = reportKey.current
    const report: CitizenReport = {
      accidentType,
      injured,
      observations,
      address: location.address,
      gps: location.gps,
      position: location.position,
      locationMethod: location.method,
      notes: notes.trim().slice(0, 500) || undefined,
      contactPhone: phone.trim() || undefined,
    }
    const result = await send({ type: 'report_incident', reportKey: key, report })
    if (!result.ok) {
      setSubmitting(false)
      setErrors((e) => ({ ...e, submit: `${result.message} Your report was not lost; try sending it again, or call 112.` }))
      return
    }
    onSubmitted(key)
  }

  const recentNearby = location
    ? state.incidents.some(
        (incident) =>
          incident.status !== 'closed' &&
          Math.hypot(incident.position.x - location.position.x, incident.position.y - location.position.y) <= 4,
      )
    : false

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-extrabold tracking-tight text-balance">Report a road accident</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Two answers are required. Everything else helps the crew but is optional.
        </p>
      </div>

      <fieldset className="flex flex-col gap-2" aria-describedby={errors.type ? 'type-error' : undefined}>
        <legend className="mb-2 text-sm font-semibold">
          What happened? <span className="text-emergency" aria-hidden>*</span>
        </legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {ACCIDENT_TYPES.map((type) => (
            <button
              key={type.id}
              type="button"
              aria-pressed={accidentType === type.id}
              onClick={() => {
                setAccidentType(type.id)
                setErrors((e) => ({ ...e, type: undefined }))
              }}
              className={cn(chip, accidentType === type.id ? chipOn : chipOff)}
            >
              {type.label}
            </button>
          ))}
        </div>
        {errors.type ? (
          <p id="type-error" role="alert" className="text-sm font-medium text-emergency-strong">
            {errors.type}
          </p>
        ) : null}
      </fieldset>

      <fieldset className="flex flex-col gap-3" aria-describedby={errors.location ? 'location-error' : undefined}>
        <legend className="mb-2 text-sm font-semibold">
          Where is it? <span className="text-emergency" aria-hidden>*</span>
        </legend>
        <Button type="button" variant="outline" size="lg" onClick={useDeviceLocation} disabled={locating} className="min-h-11 justify-start">
          {locating ? <LoaderCircle className="animate-spin" aria-hidden /> : <Crosshair aria-hidden />}
          {locating ? 'Finding your location\u2026' : 'Use my current location'}
        </Button>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Nearby landmarks">
          {DEMO_LANDMARKS.map((landmark) => (
            <button
              key={landmark.id}
              type="button"
              aria-pressed={location?.method === 'landmark' && location.address === landmark.label}
              onClick={() => chooseLandmark(landmark.id)}
              className={cn(
                chip,
                'min-h-9 px-2.5 text-xs',
                location?.method === 'landmark' && location.address === landmark.label ? chipOn : chipOff,
              )}
            >
              {landmark.label}
            </button>
          ))}
        </div>
        <FormField label="Or type the street or landmark">
          {(props) => (
            <Input
              {...props}
              value={manualAddress}
              onChange={(event) => onManualChange(event.target.value)}
              maxLength={160}
              autoComplete="street-address"
              placeholder="e.g. Elm Road near the petrol station"
            />
          )}
        </FormField>
        {errors.location ? (
          <p id="location-error" role="alert" className="text-sm font-medium text-emergency-strong">
            {errors.location}
          </p>
        ) : null}
        {location ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm leading-relaxed">
              <span className="font-semibold">Pinned:</span> {location.address}
            </p>
            {location.note ? <p className="text-sm leading-relaxed text-muted-foreground">{location.note}</p> : null}
            <LocationMap markers={[{ id: 'you', kind: 'incident', position: location.position, label: 'Accident location' }]} label={`Map pin at ${location.address}`} />
            {recentNearby ? (
              <p className="rounded-md border border-warning/40 bg-warning-subtle px-3 py-2 text-sm leading-relaxed text-warning-strong">
                An accident near here may already be reported. Please still send yours. The dispatcher will merge duplicates.
              </p>
            ) : null}
          </div>
        ) : null}
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-semibold">How many people are hurt?</legend>
        <div className="grid grid-cols-5 gap-2">
          {INJURED_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={injured === option.id}
              onClick={() => setInjured(option.id)}
              className={cn(chip, 'px-1', injured === option.id ? chipOn : chipOff)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-semibold">What can you see? (select all that apply)</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {OBSERVATIONS.map((observation) => (
            <button
              key={observation.id}
              type="button"
              aria-pressed={observations.includes(observation.id)}
              onClick={() => toggleObservation(observation.id)}
              className={cn(chip, 'justify-start text-left', observations.includes(observation.id) ? chipOn : chipOff)}
            >
              {observation.label}
            </button>
          ))}
        </div>
      </fieldset>

      <FormField label="Anything else the crew should know?" hint="Optional. Up to 500 characters.">
        {(props) => (
          <Textarea {...props} value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={500} rows={3} />
        )}
      </FormField>

      <FormField label="Your phone number" hint="Optional. Only used if the dispatcher needs to call you back." error={errors.phone}>
        {(props) => (
          <Input {...props} type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} maxLength={20} />
        )}
      </FormField>

      <div className="sticky bottom-0 -mx-4 flex flex-col gap-2 border-t border-border bg-background/95 px-4 py-3 backdrop-blur">
        {errors.submit ? (
          <p role="alert" className="text-sm leading-relaxed font-semibold text-emergency">
            {errors.submit}
          </p>
        ) : null}
        <Button type="submit" size="lg" disabled={submitting} className="min-h-12 w-full bg-emergency text-base text-emergency-foreground hover:bg-emergency/90">
          {submitting ? <LoaderCircle className="animate-spin" aria-hidden /> : <Send aria-hidden />}
          {submitting ? 'Sending report\u2026' : 'Send report'}
        </Button>
      </div>
    </form>
  )
}
