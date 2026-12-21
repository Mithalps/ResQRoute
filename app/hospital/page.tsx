import type { Metadata } from 'next'
import { HospitalDashboard } from '@/components/hospital/hospital-dashboard'
import { BackendStatusScreen } from '@/components/resq/backend-status'
import { loadConsoleData } from '@/lib/dispatch/api'

export const metadata: Metadata = {
  title: 'Hospital acceptance console · ResQRoute',
  description: 'Receiving-hospital console for answering destination offers, tracking inbound ambulances and confirming handover.',
}

export default async function HospitalPage() {
  const data = await loadConsoleData('hospital')
  if (data.kind !== 'ready') return <BackendStatusScreen problem={data} consoleName="Hospital" />
  return <HospitalDashboard snapshot={data.snapshot} />
}
