'use client'

import { FastForward, TimerOff } from 'lucide-react'
import { Panel, SimulatedTag } from '@/components/dispatcher/panel'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'

type DemoControlsProps = {
  simulate: boolean
  onSimulateChange: (enabled: boolean) => void
  onSkip: (seconds: number) => void
  lateTargetLabel?: string
  onTestLateAcceptance: () => void
}

export function DemoControls({ simulate, onSimulateChange, onSkip, lateTargetLabel, onTestLateAcceptance }: DemoControlsProps) {
  return (
    <Panel id="demo" title="Demonstration controls" eyebrow="Synthetic data only" actions={<SimulatedTag />}>
      <div className="flex items-start gap-3">
        <Switch id="simulate-network" checked={simulate} onCheckedChange={(checked) => onSimulateChange(checked)} />
        <div className="flex flex-col gap-0.5">
          <Label htmlFor="simulate-network" className="text-sm font-semibold">
            Simulate dispatch, crews and other hospitals
          </Label>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Sends new offers, assigns units and moves ambulances using the same workflow rules as the dispatcher console.
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => onSkip(30)}>
          <FastForward aria-hidden />
          Skip ahead 30s
        </Button>
        <Button variant="outline" onClick={onTestLateAcceptance} disabled={!lateTargetLabel}>
          <TimerOff aria-hidden />
          Test late acceptance
        </Button>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {lateTargetLabel
          ? `Late acceptance will retry ${lateTargetLabel}, which is already closed. The workflow must reject it.`
          : 'Late acceptance testing unlocks once one of your offers has closed (declined, timed out or superseded).'}
      </p>
    </Panel>
  )
}
