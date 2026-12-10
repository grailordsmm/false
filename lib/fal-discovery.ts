import { createHash } from 'node:crypto'
import { isAllowedFalEndpoint, isFalCatalogEntryAvailable, type FalCatalogEntry } from './fal-catalog.ts'

const catalogCacheSeconds = 300

export class FalCatalogAccessError extends Error {
  constructor() {
    super('fal.ai rejected the API key. Check or replace it in API Keys.')
  }
}

export function falCatalogErrorMessage(error: unknown) {
  return error instanceof FalCatalogAccessError ? error.message : 'Could not load models from fal.ai. Try again.'
}

function featuredPriority({ metadata }: FalCatalogEntry) {
  return Number(Boolean(metadata?.pinned)) * 2 + Number(Boolean(metadata?.highlighted))
}

async function fetchFalPage(key: string, url: URL) {
  const response = await fetch(url, {
    headers: { Authorization: `Key ${key}` },
    next: { revalidate: catalogCacheSeconds },
    signal: AbortSignal.timeout(8_000),
  })
  if (response.status === 401 || response.status === 403) throw new FalCatalogAccessError()
  if (!response.ok) throw new Error(`fal.ai catalog returned HTTP ${response.status}.`)
  return await response.json() as { models: FalCatalogEntry[]; next_cursor?: string | null; has_more?: boolean }
}

function activeCatalogEntries(models: FalCatalogEntry[]) {
  return models
    .filter((entry) => isAllowedFalEndpoint(entry.endpoint_id) && isFalCatalogEntryAvailable(entry))
    .sort((left, right) => featuredPriority(right) - featuredPriority(left))
}

export async function fetchFalDiscovery(key: string) {
  const url = new URL('https://api.fal.ai/v1/models?status=active&limit=50')
  const { models } = await fetchFalPage(key, url)
  return activeCatalogEntries(models)
}

async function fetchFalPages(key: string) {
  const url = new URL('https://api.fal.ai/v1/models?status=active&limit=100')
  const entries = new Map<string, FalCatalogEntry>()
  const cursors = new Set<string>()
  while (true) {
    const { models, next_cursor: cursor, has_more: hasMore } = await fetchFalPage(key, url)
    for (const entry of models) {
      if (!entries.has(entry.endpoint_id)) entries.set(entry.endpoint_id, entry)
    }
    if (!cursor && !hasMore) return activeCatalogEntries([...entries.values()])
    if (!cursor || cursors.has(cursor)) throw new Error('fal.ai returned an invalid catalog cursor.')
    cursors.add(cursor)
    url.searchParams.set('cursor', cursor)
  }
}

let catalogCache: { keyHash: string; expires: number; entries: Promise<FalCatalogEntry[]> } | undefined

export function fetchFalCatalog(key: string) {
  const keyHash = createHash('sha256').update(key).digest('hex')
  if (catalogCache?.keyHash === keyHash && catalogCache.expires > Date.now()) return catalogCache.entries

  const current = { keyHash, expires: Infinity, entries: fetchFalPages(key) }
  catalogCache = current
  void current.entries.then(
    () => { current.expires = Date.now() + catalogCacheSeconds * 1000 },
    () => { if (catalogCache === current) catalogCache = undefined },
  )
  return current.entries
}
