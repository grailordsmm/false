import type { Metadata } from 'next'
import { ApiKeys } from './api-keys'

export const metadata: Metadata = { title: 'API Keys' }

export default function SettingsPage() {
  return <ApiKeys />
}
