import { catalogPageSizes, defaultCatalogPageSize, isMediaCategory, type CatalogFilters, type CatalogModel, type ModelCatalogPage } from '@/lib/model-catalog'
import { FalCatalogAccessError, falCatalogErrorMessage } from '@/lib/fal-discovery'
import { readFalCatalogModels } from '@/lib/fal-models'
import { withFalThumbnails } from '@/lib/fal-thumbnails'
import { searchFamilies, searchModels } from '@/lib/model-search'

const newModelPeriod = 7 * 24 * 60 * 60 * 1000

async function catalog(request: Request, favorites?: Set<string>) {
  const params = new URL(request.url).searchParams
  const categories = params.getAll('category')
  const query = params.get('q')?.trim().slice(0, 160) ?? ''
  const allCategories = Boolean(query) && params.get('scope') === 'all'
  const family = searchFamilies.find(({ id }) => params.get('family') === id)
  if (categories.some((category) => !isMediaCategory(category))) {
    return Response.json({ error: 'Choose an Image, Video, or Audio capability.' }, { status: 400 })
  }

  const requestedPage = Number(params.get('page') ?? 1)
  const limit = catalogPageSizes.find((size) => size === Number(params.get('limit'))) ?? defaultCatalogPageSize
  if (!Number.isSafeInteger(requestedPage) || requestedPage < 1) {
    return Response.json({ error: 'Invalid catalog page.' }, { status: 400 })
  }

  try {
    const models = await readFalCatalogModels()
    if (params.get('filters') === '1') {
      const capabilities: CatalogFilters['capabilities'] = {}
      for (const { category } of models) {
        if (isMediaCategory(category)) capabilities[category] = (capabilities[category] ?? 0) + 1
      }
      return Response.json({ capabilities } satisfies CatalogFilters)
    }

    const candidates = models.filter(({ id, category }) => (allCategories || isMediaCategory(category)) &&
      (!favorites || favorites.has(id)) && (!categories.length || categories.includes(category)) &&
      (!family || id.startsWith(family.prefix)))
    const sort = params.get('sort') === 'name' ? 'name' : 'recent'
    const matches = searchModels(candidates, family ? '' : query, sort)
    const pages = Math.ceil(matches.length / limit)
    const page = Math.min(requestedPage, Math.max(1, pages))
    const now = Date.now()
    const results = matches.slice((page - 1) * limit, page * limit).map((model): CatalogModel => {
      const age = now - Date.parse(model.date ?? '')
      return {
        id: model.id, name: model.name, category: model.category, description: model.description,
        thumbnail: model.thumbnail, tags: model.tags ?? [], isNew: age >= 0 && age < newModelPeriod,
      }
    })
    return Response.json({ models: await withFalThumbnails(results), total: matches.length, pages, page } satisfies ModelCatalogPage)
  } catch (error) {
    return Response.json({ error: falCatalogErrorMessage(error) }, { status: error instanceof FalCatalogAccessError ? 403 : 502 })
  }
}

export function GET(request: Request) {
  return catalog(request)
}

export async function POST(request: Request) {
  const data = await request.json().catch(() => null)
  if (!Array.isArray(data) || data.length > 2500 || data.some((id) => typeof id !== 'string' || id.length > 200)) {
    return Response.json({ error: 'Invalid favorites.' }, { status: 400 })
  }
  return catalog(request, new Set(data))
}
