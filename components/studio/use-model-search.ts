'use client'

import { useEffect, useRef, useState } from 'react'
import type { CatalogPage, Model } from '@/lib/fal-catalog'
import { readApi } from './catalog'

export function mergeModels(first: Model[], second: Model[]) {
  const models = new Map(first.map((model) => [model.id, model]))
  for (const model of second) if (!models.has(model.id)) models.set(model.id, model)
  return [...models.values()]
}

type Search = { request: string; page?: CatalogPage; error?: string }
type Pagination = { request: string; pending?: boolean; error?: string }

export function useModelSearch(term: string, enabled: boolean, options: {
  namespace?: string; family?: string; mediaOnly?: boolean; preview?: boolean
} = {}) {
  const [attempt, setAttempt] = useState(0)
  const [search, setSearch] = useState<Search>()
  const [pagination, setPagination] = useState<Pagination>()
  const controller = useRef<AbortController>(null)
  const { namespace, family, mediaOnly, preview } = options
  const params = new URLSearchParams({ q: term, sort: 'relevant' })
  if (mediaOnly) params.set('media', '1')
  if (namespace) params.set('namespace', namespace)
  if (family) params.set('family', family)
  if (preview) params.set('preview', '1')
  const url = '/api/models?' + params
  const request = url + '&attempt=' + attempt
  const current = enabled && search?.request === request ? search : undefined
  const more = pagination?.request === request ? pagination : undefined

  useEffect(() => {
    if (!enabled) return
    const active = new AbortController()
    controller.current = active
    const timer = window.setTimeout(() => {
      void readApi<CatalogPage>(url, active.signal).then((page) => {
        if (!active.signal.aborted) setSearch({ request, page })
      }).catch((problem) => {
        if (!active.signal.aborted) setSearch({ request, error: problem instanceof Error ? problem.message : 'Could not search models.' })
      })
    }, term ? 250 : 0)
    return () => { window.clearTimeout(timer); active.abort() }
  }, [request, term, url, enabled])

  async function loadMore() {
    const cursor = current?.page?.nextCursor
    const signal = controller.current?.signal
    if (!cursor || !signal || more?.pending) return
    setPagination({ request, pending: true })
    try {
      const page = await readApi<CatalogPage>(url + '&cursor=' + encodeURIComponent(cursor), signal)
      if (!signal.aborted) {
        setSearch((existing) => existing === current && existing?.page
          ? { request, page: { ...page, models: mergeModels(existing.page.models, page.models) } }
          : existing)
        setPagination(undefined)
      }
    } catch (problem) {
      if (!signal.aborted) setPagination({ request, error: problem instanceof Error ? problem.message : 'Could not load more models.' })
    }
  }

  function resetPagination() {
    setPagination(undefined)
  }

  return {
    current, loadMore, resetPagination, loadingMore: more?.pending, moreError: more?.error,
    retry: () => setAttempt((count) => count + 1),
  }
}
