import type { Model } from './fal-catalog'

export const searchFamilies = [
  { id: 'happy-wan', label: 'Happy Wan', provider: 'Alibaba', badge: 'New', prefix: 'alibaba/happy-wan/' },
  { id: 'flux-3-max', label: 'FLUX 3 Max', provider: 'Black Forest Labs', badge: 'New', prefix: 'blackforestlabs/flux-3-max/' },
  { id: 'flux-3-1-video', label: 'FLUX 3.1 Video', provider: 'Black Forest Labs', badge: 'New', prefix: 'blackforestlabs/flux-3.1/' },
  { id: 'h3-max', label: 'H3 Max', provider: 'MiniMax', badge: 'Trending', prefix: 'minimax/h3-max' },
  { id: 'seedance', label: 'Seedance', provider: 'ByteDance', badge: 'Trending', prefix: 'bytedance/seedance' },
  { id: 'kling-4', label: 'Kling 4.0', provider: 'Kuaishou', badge: 'Trending', prefix: 'kling/v4/' },
] as const

export type SearchFamily = typeof searchFamilies[number]['id']

export type ModelSearchHome = {
  featured: { id: SearchFamily; count: number; thumbnail?: string }[]
  recent: Model[]
}

export function searchModels<T extends Model>(models: T[], query: string, sort: 'recent' | 'name' | 'relevant'): T[] {
  const normalize = (value: string) => value.toLowerCase().replace(/[\s/_-]+/g, ' ').trim()
  const term = normalize(query)
  const words = term.split(' ').filter(Boolean)
  const entries = models.flatMap((model) => {
    const name = normalize(model.name)
    const id = normalize(model.id)
    const text = normalize([model.id, model.name, model.category, model.description, ...(model.tags ?? [])].join(' '))
    if (words.some((word) => !text.includes(word))) return []
    const rank = id === term || name === term ? 0 : name.includes(term) || id.includes(term) ? 1 : 2
    return [{ model, rank }]
  })
  return entries.sort((left, right) => {
    if (sort === 'relevant' && left.rank !== right.rank) return left.rank - right.rank
    if (sort !== 'name') {
      const dateOrder = (right.model.date ?? '').localeCompare(left.model.date ?? '')
      if (dateOrder) return dateOrder
    }
    return left.model.name.localeCompare(right.model.name) || left.model.id.localeCompare(right.model.id)
  }).map(({ model }) => model)
}
