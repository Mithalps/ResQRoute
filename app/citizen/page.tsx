import type { Metadata } from 'next'
import { CitizenApp } from '@/components/citizen/citizen-app'
import { citizenBootstrap } from '@/lib/dispatch/api'

export const metadata: Metadata = {
  title: 'Report a road accident · ResQRoute',
  description: 'Report a road accident in seconds and follow the emergency response as it happens.',
}

export default function CitizenPage() {
  return <CitizenApp snapshot={citizenBootstrap()} />
}
