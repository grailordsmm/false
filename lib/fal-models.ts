import { toFalModel, type Model } from './fal-catalog.ts'
import { fetchFalCatalog, fetchFalDiscovery } from './fal-discovery.ts'
import { getFalApiKey } from './provider-key-store.ts'

export async function readFalCatalogModels({ key, featuredOnly = false }: { key?: string; featuredOnly?: boolean } = {}): Promise<Model[]> {
  key ??= await getFalApiKey()
  if (!key) return []

  const fetchModels = featuredOnly ? fetchFalDiscovery : fetchFalCatalog
  return (await fetchModels(key)).map(toFalModel)
}
