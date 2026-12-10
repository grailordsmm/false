import type { Metadata } from 'next'
import { FalKeyPrompt } from '@/components/studio/fal-key-prompt'
import { StudioHeader } from '@/components/studio/reference'
import { getFalApiKey } from '@/lib/provider-key-store'
import { ModelCatalog } from './model-catalog'
import '@/components/studio/studio.css'
import './models.css'

export const metadata: Metadata = { title: 'Models' }
export const dynamic = 'force-dynamic'

export default async function ModelsPage({ searchParams }: PageProps<'/models'>) {
  const { q, family, scope } = await searchParams
  const query = typeof q === 'string' ? q.trim().slice(0, 160) : ''
  const popupSearch = scope === 'all' && query
    ? { family: typeof family === 'string' ? family : undefined }
    : undefined
  const configured = Boolean(await getFalApiKey())
  return (
    <div className="fc-app fc-models-app">
      <StudioHeader modelsActive modelSearchEnabled={configured} />
      <main id="main-content" className="fc-main">
        <div className="models-page">
          <h1 className="fc-visually-hidden">Models</h1>
          {configured ? <ModelCatalog initialQuery={query} initialPopupSearch={popupSearch} /> : <FalKeyPrompt />}
        </div>
      </main>
    </div>
  )
}
