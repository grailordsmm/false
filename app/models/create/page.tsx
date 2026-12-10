import { FalKeyPrompt } from '@/components/studio/fal-key-prompt'
import { StudioHeader } from '@/components/studio/reference'
import { Studio } from '@/components/studio/studio'
import type { Model } from '@/lib/fal-catalog'
import { FalCatalogAccessError, falCatalogErrorMessage } from '@/lib/fal-discovery'
import { readFalCatalogModels } from '@/lib/fal-models'
import { isMediaCategory } from '@/lib/model-catalog'
import { getFalApiKey } from '@/lib/provider-key-store'

export const dynamic = 'force-dynamic'

function createCatalogState(content: ReactNode) {
  return (
    <div className="fc-app">
      <StudioHeader modelSearchEnabled={false} />
      <main id="main-content" className="fc-main">{content}</main>
    </div>
  )
}

export default async function CreateModelPlayground() {
  const key = await getFalApiKey()
  if (!key) return createCatalogState(<FalKeyPrompt />)

  let catalog: Model[]
  let featured: Model[]
  try {
    [catalog, featured] = await Promise.all([
      readFalCatalogModels({ key }),
      readFalCatalogModels({ key, featuredOnly: true }),
    ])
  } catch (error) {
    const message = falCatalogErrorMessage(error)
    return createCatalogState(error instanceof FalCatalogAccessError
      ? <FalKeyPrompt message={message} />
      : <p className="fc-state" role="alert">{message}</p>)
  }

  const models = catalog.filter(({ category }) => isMediaCategory(category))
  const providers = [...new Set(models.map(({ id }) => id.split('/', 1)[0]))]
  const suggestions = featured.filter(({ category }) => isMediaCategory(category)).slice(0, 5)
  return <Studio initialEndpoint="" configured={false} modelSuggestions={suggestions} modelProviders={providers} />
}
import type { ReactNode } from 'react'
