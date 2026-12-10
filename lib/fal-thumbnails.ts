import type { FalCatalogEntry, Model } from './fal-catalog'

export async function withFalThumbnails<T extends Pick<Model, 'id' | 'thumbnail'>>(models: T[]): Promise<T[]> {
  if (!models.length) return models
  const url = new URL('https://api.fal.ai/v1/models')
  url.searchParams.set('status', 'active')
  url.searchParams.set('limit', String(models.length))
  for (const { id } of [...models].sort((a, b) => a.id.localeCompare(b.id))) url.searchParams.append('endpoint_id', id)
  try {
    const response = await fetch(url, { next: { revalidate: 300 }, signal: AbortSignal.timeout(3000) })
    if (!response.ok) return models
    const { models: live }: { models: FalCatalogEntry[] } = await response.json()
    const thumbnails = new Map(live.map(({ endpoint_id, metadata }) => [endpoint_id, metadata?.thumbnail_url]))
    return models.map((model) => thumbnails.has(model.id) ? { ...model, thumbnail: thumbnails.get(model.id) } : model)
  } catch {
    return models
  }
}
