import { FlaskConical, Server } from 'lucide-react'
import type { DispatchMode } from '@/lib/dispatch/config'

export function DemoNotice({ mode = 'demo' }: { mode?: DispatchMode }) {
  const Icon = mode === 'http' ? Server : FlaskConical
  return (
    <div
      role="note"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-warning/50 bg-warning-subtle px-4 py-2.5 text-sm text-warning-strong"
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      {mode === 'http' ? (
        <p className="leading-relaxed">
          <strong className="font-bold">Test environment.</strong> Connected to the ResQRoute backend on server time. All
          incidents, hospitals and units are synthetic test data. This console is not connected to any emergency network.
        </p>
      ) : (
        <p className="leading-relaxed">
          <strong className="font-bold">Demonstration mode.</strong> All incidents, hospitals, units and responses are
          synthetic and run on a local simulation clock. This console is not connected to any emergency network.
        </p>
      )}
    </div>
  )
}
