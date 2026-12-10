import type { Metadata } from 'next'
import { StorageSettings } from './storage-settings'

export const metadata: Metadata = { title: 'Storage' }

export default function StoragePage() {
  return <StorageSettings />
}
