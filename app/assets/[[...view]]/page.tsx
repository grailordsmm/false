import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { isAssetEntityType } from '@/lib/asset-entities'
import { AssetsLibrary, type AssetsView } from '../assets-library'
import '@/components/studio/studio.css'
import '../assets.css'

export const metadata: Metadata = { title: 'Assets' }

export default async function AssetsPage({ params }: { params: Promise<{ view?: string[] }> }) {
  const { view = [] } = await params
  const [section = 'home', destination] = view
  if (view.length > 2) notFound()
  if (section === 'entities') {
    if (!isAssetEntityType(destination)) notFound()
    return <AssetsLibrary key={destination} view="entities" entityType={destination} />
  }
  if ((destination && section !== 'collections') || !['home', 'all', 'collections', 'favorites'].includes(section)) notFound()
  return <AssetsLibrary key={destination ?? section} view={section as AssetsView} collectionId={destination} />
}
