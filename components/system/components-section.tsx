'use client'

import { Ambulance, BedDouble, Loader2, MapPin, Phone, Plus, Send, Siren } from 'lucide-react'
import { FormField } from '@/components/resq/form-field'
import { LiveIndicator, StatusBadge } from '@/components/resq/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Section, Specimen } from './section'

export function ComponentsSection() {
  return (
    <Section
      id="components"
      eyebrow="05 · Components"
      title="Controls built for gloved hands and tired eyes"
      description="One primary action per view. Emergency buttons are solid red and reserved for irreversible, life-critical actions such as raising an SOS or declaring a trauma alert."
    >
      <div className="flex flex-col gap-4">
        <h3 className="text-lg font-bold">Buttons</h3>
        <div className="grid gap-4 lg:grid-cols-2">
          <Specimen label="Variants · default 40px">
            <Button>
              <Send aria-hidden />
              Dispatch unit
            </Button>
            <Button variant="navy">Assign</Button>
            <Button variant="outline">Reassign</Button>
            <Button variant="secondary">Add note</Button>
            <Button variant="ghost">Cancel</Button>
            <Button variant="link">View log</Button>
          </Specimen>
          <Specimen label="Status actions">
            <Button variant="emergency">
              <Siren aria-hidden />
              Trauma alert
            </Button>
            <Button variant="success">
              <BedDouble aria-hidden />
              Accept patient
            </Button>
            <Button variant="destructive">Decline</Button>
            <Button disabled>
              <Loader2 className="animate-spin" aria-hidden />
              Routing…
            </Button>
          </Specimen>
          <Specimen label="Sizes · sm 32 · default 40 · lg 48 · xl 56">
            <Button size="sm">Small</Button>
            <Button>Default</Button>
            <Button size="lg">Large</Button>
            <Button size="icon" variant="outline" aria-label="Call unit">
              <Phone aria-hidden />
            </Button>
          </Specimen>
          <Specimen label="Citizen SOS · xl, full width">
            <Button size="xl" variant="emergency" className="w-full">
              <Siren aria-hidden />
              Report an accident
            </Button>
          </Specimen>
        </div>
      </div>

      <div className="flex flex-col gap-4">
        <h3 className="text-lg font-bold">Inputs and forms</h3>
        <div className="grid gap-4 rounded-lg border border-border bg-card p-5 md:grid-cols-2">
          <FormField label="Incident location" hint="Street address, landmark or GPS pin" required>
            {(p) => (
              <div className="relative">
                <MapPin className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input {...p} className="pl-9" placeholder="Ring Road junction, Exit 4" />
              </div>
            )}
          </FormField>
          <FormField label="Casualties" error="Enter at least 1 casualty" required>
            {(p) => <Input {...p} type="number" inputMode="numeric" defaultValue="0" />}
          </FormField>
          <FormField label="Destination hospital">
            {(p) => (
              <Select defaultValue="stmary">
                <SelectTrigger id={p.id} aria-describedby={p['aria-describedby']} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="stmary">{"St. Mary's General · 6 min"}</SelectItem>
                  <SelectItem value="city">City Trauma Centre · 11 min</SelectItem>
                  <SelectItem value="north">Northside Medical · 14 min</SelectItem>
                </SelectContent>
              </Select>
            )}
          </FormField>
          <FormField label="Dispatcher notes" hint="Visible to the receiving hospital">
            {(p) => <Textarea {...p} rows={2} placeholder="Two-vehicle collision, one trapped" />}
          </FormField>
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1.5 text-sm font-semibold">Patient condition</legend>
            <RadioGroup defaultValue="serious" className="flex flex-wrap gap-4">
              {['Critical', 'Serious', 'Stable'].map((v) => (
                <div key={v} className="flex items-center gap-2">
                  <RadioGroupItem value={v.toLowerCase()} id={`cond-${v}`} />
                  <Label htmlFor={`cond-${v}`}>{v}</Label>
                </div>
              ))}
            </RadioGroup>
          </fieldset>
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Checkbox id="police" defaultChecked />
              <Label htmlFor="police">Notify traffic police</Label>
            </div>
            <div className="flex items-center gap-2">
              <Switch id="share-loc" defaultChecked />
              <Label htmlFor="share-loc">Share live location with hospital</Label>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-4">
        <h3 className="text-lg font-bold">Badges and live status</h3>
        <div className="grid gap-4 lg:grid-cols-2">
          <Specimen label="Severity · icon + label, never colour alone">
            <StatusBadge severity="critical" solid />
            <StatusBadge severity="critical" />
            <StatusBadge severity="serious" />
            <StatusBadge severity="stable" />
            <StatusBadge severity="info" label="Rerouted" />
            <StatusBadge severity="neutral" />
          </Specimen>
          <Specimen label="Operational chips and live indicators">
            <Badge variant="outline">
              <Ambulance aria-hidden />
              A-14
            </Badge>
            <Badge variant="secondary">ALS</Badge>
            <Badge variant="success">
              <Plus aria-hidden />4 beds
            </Badge>
            <LiveIndicator />
            <LiveIndicator label="Incoming" tone="emergency" />
          </Specimen>
        </div>
      </div>
    </Section>
  )
}
