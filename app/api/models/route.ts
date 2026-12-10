import { falRealtimeContracts, getFalInputSchema, getRealtimeInputs, isAllowedFalEndpoint, isFalCatalogEntryAvailable, toFalModel, type CatalogPage, type FalCatalogEntry, type ModelDetail } from '@/lib/fal-catalog'
import { FalCatalogAccessError, falCatalogErrorMessage } from '@/lib/fal-discovery'
import { readFalCatalogModels } from '@/lib/fal-models'
import { withFalPlayground } from '@/lib/fal-playground'
import { fetchFalPublicPage } from '@/lib/fal-public-page'
import { withFalThumbnails } from '@/lib/fal-thumbnails'
import { isMediaCategory } from '@/lib/model-catalog'
import { searchFamilies, searchModels, type ModelSearchHome } from '@/lib/model-search'
import { getFalApiKey } from '@/lib/provider-key-store'

async function modelSearchHome() {
  const sorted = searchModels(await readFalCatalogModels(), '', 'recent')
  const featured = searchFamilies.map(({ id, prefix }) => {
    const models = sorted.filter((model) => model.id.startsWith(prefix))
    return { id, count: models.length, representative: models.find((model) => model.thumbnail) ?? models[0] }
  })
  const previews = await withFalThumbnails(featured.flatMap(({ representative }) => representative && !representative.thumbnail ? [representative] : []))
  const thumbnails = new Map(previews.map((model) => [model.id, model.thumbnail]))
  return Response.json({
    featured: featured.map(({ id, count, representative }) => ({
      id, count, thumbnail: representative && (representative.thumbnail ?? thumbnails.get(representative.id)),
    })),
    recent: sorted.filter(({ category, date }) => date && isMediaCategory(category)).slice(0, 5),
  } satisfies ModelSearchHome)
}

async function listModels(params: URLSearchParams) {
  const pageSize = params.get('preview') === '1' ? 10 : 24
  const cursor = Number(params.get('cursor') ?? 0)
  const offset = Number.isSafeInteger(cursor) && cursor > 0 ? cursor : 0
  const category = params.get('category')?.trim()
  const namespace = params.get('namespace')
  const family = searchFamilies.find(({ id }) => params.get('family') === id)
  const mediaOnly = params.get('media') === '1'
  const models = (await readFalCatalogModels())
    .filter((model) => (!category || model.category === category) &&
      (!namespace || model.id.split('/', 1)[0] === namespace) && (!mediaOnly || isMediaCategory(model.category)) &&
      (!family || model.id.startsWith(family.prefix)))
  if (namespace && params.get('options') === '1') {
    return Response.json({ models, nextCursor: null, total: models.length } satisfies CatalogPage)
  }
  const sort = params.get('sort') === 'relevant' ? 'relevant' : 'recent'
  const matches = searchModels(models, family ? '' : params.get('q')?.slice(0, 1024) ?? '', sort)
  const next = offset + pageSize
  const visible = await withFalThumbnails(matches.slice(offset, next))
  return Response.json({ models: visible, nextCursor: next < matches.length ? String(next) : null, total: matches.length } satisfies CatalogPage)
}

function modelNotFound() {
  return Response.json({ error: 'This model could not be found.' }, { status: 404 })
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const id = params.get('id')
  if (!id) {
    try { return await (params.get('view') === 'search-home' ? modelSearchHome() : listModels(params)) }
    catch (error) {
      return Response.json({ error: falCatalogErrorMessage(error) }, { status: error instanceof FalCatalogAccessError ? 403 : 502 })
    }
  }

  if (!/^[\w.-]+(?:\/[\w.-]+)+$/.test(id) || id.length > 200 ||
      id.split('/').some((segment) => segment === '.' || segment === '..')) {
    return Response.json({ error: 'Invalid model endpoint.' }, { status: 400 })
  }
  if (!isAllowedFalEndpoint(id)) return modelNotFound()
  if (!await getFalApiKey()) return Response.json({ error: 'Add an API key to load models.' }, { status: 403 })

  const realtimeApp = falRealtimeContracts.get(id)
  const upstream = new URL('https://api.fal.ai/v1/models')
  upstream.searchParams.set('status', 'active')
  upstream.searchParams.set('endpoint_id', id)
  if (!realtimeApp) upstream.searchParams.set('expand', 'openapi-3.0')

  const playground = fetchFalPublicPage(id).catch(() => undefined)

  async function detailResponse(detail: ModelDetail) {
    const html = await playground
    if (html) {
      try { return Response.json(withFalPlayground(detail, html)) }
      catch { /* The public page can change independently of the API schema. */ }
    }
    return Response.json(detail)
  }

  try {
    const options = { next: { revalidate: 300 }, signal: AbortSignal.timeout(15_000) } as const
    const response = await fetch(upstream, options)
    if (!response.ok) {
      if (response.status === 404) return modelNotFound()
      return Response.json(
        { error: response.status === 429 ? 'fal is limiting catalog requests. Try again in a moment.' : 'The fal catalog is unavailable.' },
        { status: response.status === 429 ? 429 : 502 },
      )
    }
    const data: { models: FalCatalogEntry[] } = await response.json()
    const entry = data.models.find((model) => model.endpoint_id === id)
    if (!entry || !isFalCatalogEntryAvailable(entry)) return modelNotFound()
    if (realtimeApp) {
      const contract = await fetch(`https://fal.ai/api/apps/fal-ai/${realtimeApp}/asyncapi.json`, options)
      const inputs = contract.ok ? getRealtimeInputs(await contract.json()) : undefined
      if (!inputs) return Response.json({ error: 'Could not load the live session inputs. Try again.' }, { status: 502 })
      return detailResponse({ model: toFalModel(entry), inputs, transport: 'webrtc' })
    }
    const inputs = getFalInputSchema(entry.openapi)
    return detailResponse({ model: toFalModel(entry), inputs })
  } catch {
    return Response.json({ error: 'Could not reach the fal catalog. Try again.' }, { status: 502 })
  }
}
