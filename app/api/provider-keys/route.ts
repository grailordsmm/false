import { FalCatalogAccessError, fetchFalDiscovery } from '@/lib/fal-discovery'
import { listProviderKeys, localRequest, parseProviderKey, removeProviderKey, storeProviderKey } from '@/lib/provider-key-store'

function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

function forbidden() {
  return reply({ error: 'API keys are managed from this local app.' }, 403)
}

export async function GET(request: Request) {
  if (!localRequest(request)) return forbidden()
  try {
    return reply({ keys: await listProviderKeys() })
  } catch {
    return reply({ error: 'Could not read the locally saved keys.' }, 500)
  }
}

export async function POST(request: Request) {
  if (!localRequest(request, true)) return forbidden()
  const data: unknown = await request.json().catch(() => null)
  const fields = parseProviderKey(data)
  if (typeof fields === 'string') return reply({ error: fields }, 400)
  if (fields.provider === 'fal' && fields.access !== 'management' && fields.access !== 'readonly') {
    try { await fetchFalDiscovery(fields.secret) }
    catch (error) {
      if (error instanceof FalCatalogAccessError) return reply({ error: 'fal.ai rejected this API key. Paste a valid key from your fal.ai dashboard.' }, 422)
    }
  }
  try {
    return reply({ key: await storeProviderKey(fields) }, 201)
  } catch {
    return reply({ error: 'Could not save the API key.' }, 500)
  }
}

export async function DELETE(request: Request) {
  if (!localRequest(request, true)) return forbidden()
  const id = new URL(request.url).searchParams.get('id') ?? ''
  try {
    if (!await removeProviderKey(id)) return reply({ error: 'Invalid key ID.' }, 400)
    return reply({ removed: true })
  } catch {
    return reply({ error: 'Could not remove the API key.' }, 500)
  }
}
