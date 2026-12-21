import type { Metadata } from 'next'
import { DispatcherDashboard } from '@/components/dispatcher/dispatcher-dashboard'
import { BackendStatusScreen } from '@/components/resq/backend-status'
import { loadConsoleData } from '@/lib/dispatch/api'

export const metadata: Metadata = {
  title: 'Dispatch command centre · ResQRoute',
  description: 'Emergency dispatcher console for coordinating incidents, hospital acceptance and ambulance journeys.',
}

export default async function DispatcherPage() {
  const data = await loadConsoleData('dispatcher')
  if (data.kind !== 'ready') return <BackendStatusScreen problem={data} consoleName="Dispatch" />
  return <DispatcherDashboard snapshot={data.snapshot} />
}
