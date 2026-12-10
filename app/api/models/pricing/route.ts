import { isAllowedFalEndpoint } from '@/lib/fal-catalog'
import { falRate, readPublicFalPricing } from '@/lib/fal-pricing'
import { fetchFalPublicPage } from '@/lib/fal-public-page'
import { getFalApiKey, localRequest } from '@/lib/provider-key-store'

async function publicPricing(id: string) {
  const html = await fetchFalPublicPage(id)
  if (html) return readPublicFalPricing(html, id)
}

async function platformPricing(id: string) {
  const key = await getFalApiKey()
  if (!key) return
  const url = new URL('https://api.fal.ai/v1/models/pricing')
  url.searchParams.set('endpoint_id', id)
  const response = await fetch(url, {
    headers: { Authorization: 'Key ' + key },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(8_000),
  })
  if (!response.ok) return
  const data = await response.json() as { prices?: { endpoint_id: string; unit_price: number; currency: string; unit: string }[] }
  const price = data.prices?.find((entry) => entry.endpoint_id === id)
  if (price) return falRate(price.unit_price, price.currency, price.unit)
}

export async function GET(request: Request) {
  if (!localRequest(request)) return Response.json({ error: 'Local access only.' }, { status: 403 })
  const id = new URL(request.url).searchParams.get('id') ?? ''
  if (!/^[\w.-]+(?:\/[\w.-]+)+$/.test(id) || id.length > 200 ||
      id.split('/').some((part) => part === '.' || part === '..')) {
    return Response.json({ error: 'Invalid model endpoint.' }, { status: 400 })
  }
  if (!isAllowedFalEndpoint(id)) return Response.json({ error: 'This model could not be found.' }, { status: 404 })

  const published = await publicPricing(id).catch(() => undefined)
  if (published !== undefined) return Response.json({ pricing: published })

  const rate = await platformPricing(id).catch(() => undefined)
  return Response.json({ pricing: rate ? { rate } : null })
}
