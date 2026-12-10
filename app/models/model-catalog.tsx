'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { readApi } from '@/components/studio/catalog'
import { StudioIcon } from '@/components/studio/studio-icons'
import { StudioSelect } from '@/components/studio/studio-select'
import { categoryName } from '@/lib/fal-catalog'
import { catalogPageSizes, defaultCatalogPageSize, isMediaCategory, modelCapabilities, type CatalogFilters, type CatalogModel, type MediaCategory, type ModelCatalogPage } from '@/lib/model-catalog'
import { useCatalogFavorites } from './catalog-favorites'
import { CapabilityIcon, CatalogNewIcon, type CapabilityMedium } from './catalog-icons'
import { catalogBrand } from './catalog-logos'

const capabilityGroups = Object.entries(modelCapabilities).map(([name, categories]) => ({ name: name as keyof typeof modelCapabilities, categories }))
const suggestedCapabilities: MediaCategory[] = ['image-to-video', 'text-to-image', 'image-to-image', 'text-to-audio', 'text-to-speech']

function capabilityLabel(category: MediaCategory, separator = ' to ') {
  return category.split('-to-').map((word) => word[0].toUpperCase() + word.slice(1)).join(separator)
}

function previewThumbnail(url: string) {
  const filename = url.match(/^https:\/\/v3[a-z]*\.fal\.media\/[^?#]*\/([^/?#]+)\.(?:jpe?g|png|webp)$/i)?.[1]
  return filename ? `https://refinery.fal.media/url/${encodeURIComponent(url)}/tr:w-720,q-80/${filename}.webp` : url
}

function ModelCard({ model, eager, favorite, onFavorite }: {
  model: CatalogModel; eager: boolean; favorite: boolean; onFavorite: (id: string) => void;
}) {
  const [copyStatus, setCopyStatus] = useState('Copy')
  const category = model.category
  const media = isMediaCategory(category) ? category.split('-to-') as [CapabilityMedium, CapabilityMedium] : undefined
  const output = media?.[1]
  const [namespace, ...path] = model.id.split('/')
  const href = '/models/' + model.id.split('/').map(encodeURIComponent).join('/')
  const thumbnail = model.thumbnail?.startsWith('https://') ? model.thumbnail : undefined
  const brand = catalogBrand(namespace)

  async function copyEndpoint() {
    try {
      await navigator.clipboard.writeText(model.id)
      setCopyStatus('Copied')
    } catch {
      setCopyStatus('Copy failed')
    }
  }

  return (
    <article className="models-card" data-medium={output === 'speech' ? 'audio' : output}>
      <div className="models-card-art">
        {output ? <CapabilityIcon medium={output} size={32} /> : <StudioIcon name="box" size={32} />}
        {thumbnail && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={previewThumbnail(thumbnail)} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" onError={({ currentTarget: image }) => {
            if (image.getAttribute('src') !== thumbnail) image.src = thumbnail
            else image.hidden = true
          }} />
        )}
        {model.isNew && <span className="models-new"><CatalogNewIcon />new</span>}
      </div>
      <button type="button" className="models-favorite" aria-pressed={favorite} aria-label={`${favorite ? 'Remove from' : 'Add to'} favorites: ${model.id}`} onClick={() => onFavorite(model.id)}>
        <StudioIcon name="favorite" size={16} filled={favorite} />
      </button>
      <div className="models-card-body">
        <div className="models-card-heading">
          {brand && <span className="models-lab-logo" title={brand.name}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={brand.logo} alt={`${brand.name} logo`} width={14} height={14} loading={eager ? 'eager' : 'lazy'} onError={(event) => { event.currentTarget.parentElement?.setAttribute('hidden', '') }} />
          </span>}
          <h2><Link className="models-card-link" href={href} prefetch={false} title={model.id}>
            <span>{namespace}/</span>{path.join('/')}
          </Link></h2>
          <button type="button" className="models-copy" aria-label={`${copyStatus} endpoint ${model.id}`} title={copyStatus} onClick={() => void copyEndpoint()} onBlur={() => setCopyStatus('Copy')}>
            <StudioIcon name={copyStatus === 'Copied' ? 'check' : 'copy'} size={11} />
          </button>
        </div>
        {model.description && <p className="models-description">{model.description}</p>}
        {model.tags.length > 0 && <ul className="models-tags" aria-label="Tags">
          {[...new Set(model.tags)].slice(0, 3).map((tag) => <li key={tag}>{tag}</li>)}
        </ul>}
        {category && <div className="models-card-footer">
          <span className="models-capability">
            {media && <span><CapabilityIcon medium={media[0]} /></span>}
            <span>{isMediaCategory(category) ? capabilityLabel(category, '-to-') : categoryName(category)}</span>
            {media && <span><CapabilityIcon medium={media[1]} /></span>}
          </span>
        </div>}
      </div>
    </article>
  )
}

function CatalogPagination({ data, first, last, onPage }: { data: ModelCatalogPage; first: number; last: number; onPage: (page: number) => void }) {
  const start = Math.min(Math.max(1, data.page - 2), Math.max(1, data.pages - 4))
  const pages = [...new Set([1, ...Array.from({ length: Math.min(5, data.pages) }, (_, index) => start + index), data.pages])]

  return (
    <footer className="models-footer">
      {first > 0 && <p>Showing {first.toLocaleString()} to {last.toLocaleString()} of {data.total.toLocaleString()} results</p>}
      {data.pages > 1 && <nav className="models-pagination" aria-label="Catalog pages">
        <button type="button" disabled={data.page <= 1} onClick={() => onPage(data.page - 1)} aria-label="Go to previous page"><StudioIcon name="left" size={15} /></button>
        {pages.map((page, index) => <span key={page}>
          {index > 0 && page - pages[index - 1] > 1 && <span aria-hidden="true">…</span>}
          <button type="button" aria-current={data.page === page ? 'page' : undefined} aria-label={`Go to page ${page}`} onClick={() => { if (data.page !== page) onPage(page) }}>{page}</button>
        </span>)}
        <button type="button" disabled={data.page >= data.pages} onClick={() => onPage(data.page + 1)} aria-label="Go to next page"><StudioIcon name="right" size={15} /></button>
      </nav>}
    </footer>
  )
}

export function ModelCatalog({ initialQuery, initialPopupSearch }: { initialQuery: string; initialPopupSearch?: { family?: string } }) {
  const searchInput = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLElement>(null)
  const { favorites, toggleFavorite } = useCatalogFavorites()
  const [query, setQuery] = useState(initialQuery)
  const [popupSearch, setPopupSearch] = useState(initialPopupSearch)
  const [categories, setCategories] = useState<MediaCategory[]>([])
  const [sort, setSort] = useState('recent')
  const [limit, setLimit] = useState<number>(defaultCatalogPageSize)
  const [page, setPage] = useState(1)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [retry, setRetry] = useState(0)
  const [filters, setFilters] = useState<CatalogFilters>()
  const [loaded, setLoaded] = useState<{ key: string; data?: ModelCatalogPage; error?: string }>()

  const term = query.trim()
  const params = new URLSearchParams({ q: term, sort, limit: String(limit), page: String(page) })
  if (popupSearch) params.set('scope', 'all')
  if (popupSearch?.family) params.set('family', popupSearch.family)
  for (const category of categories) params.append('category', category)
  const url = '/api/models/catalog?' + params.toString()
  const favoriteIds = favoritesOnly ? JSON.stringify([...favorites]) : undefined
  const key = `${url}#${retry}:${favoriteIds ?? ''}`
  const current = loaded?.key === key ? loaded : undefined
  const data = current?.data
  const first = data?.models.length ? (data.page - 1) * limit + 1 : 0
  const last = data?.models.length ? first + data.models.length - 1 : 0
  const filterCount = categories.length + Number(favoritesOnly)
  const favoritesEmpty = favoritesOnly && !term && categories.length === 0
  const emptyMessage = favoritesOnly
    ? (favoritesEmpty ? 'No active favorites. Select the heart on a model to save it.' : 'No favorites match your search or filters.')
    : 'No models match your search or filters.'

  useEffect(() => {
    if (window.location.hash === '#model-search') searchInput.current?.focus()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void readApi<CatalogFilters>('/api/models/catalog?filters=1', controller.signal).then((data) => {
      if (!controller.signal.aborted) setFilters(data)
    }, () => {
      // Category filters also work when counts are temporarily unavailable.
    })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(url, {
          signal: controller.signal,
          cache: 'no-store',
          ...(favoriteIds && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: favoriteIds }),
        })
        const result = await response.json()
        if (!response.ok) throw new Error(result.error || 'Could not load models.')
        if (!controller.signal.aborted) setLoaded({ key, data: result })
      } catch (error) {
        if (!controller.signal.aborted) setLoaded({ key, error: error instanceof Error ? error.message : 'Could not load models.' })
      }
    }, term ? 250 : 0)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [favoriteIds, key, term, url])

  function changeQuery(value: string) {
    setQuery(value)
    setPopupSearch(undefined)
    setPage(1)
  }

  function toggleCategory(value: MediaCategory) {
    setCategories((selected) => selected.includes(value) ? selected.filter((category) => category !== value) : [...selected, value])
    setPage(1)
  }

  function changePage(next: number) {
    setPage(next)
    results.current?.focus({ preventScroll: true })
    results.current?.scrollIntoView({ block: 'start' })
  }

  return (
    <>
      <div className="models-search-band">
        <div className="models-search" role="search">
          <StudioIcon name="search" size={20} />
          <input ref={searchInput} id="model-search" type="search" aria-label="Search models" placeholder="Search by model, task, category and more" maxLength={160} value={query} onChange={(event) => changeQuery(event.target.value)} />
          {query && <button type="button" aria-label="Clear search" onClick={() => { changeQuery(''); searchInput.current?.focus() }}><StudioIcon name="close" size={17} /></button>}
        </div>
        <div className="models-search-suggestions" role="group" aria-label="Suggested capabilities">
          <span>Try:</span>
          {suggestedCapabilities.map((category) => <button type="button" key={category} aria-pressed={categories.includes(category)} onClick={() => toggleCategory(category)}>
            {capabilityLabel(category)}
          </button>)}
        </div>
      </div>

      <div className="models-layout">
        <aside className="models-filters" id="models-capability-filters" data-expanded={filtersOpen} aria-label="Model filters">
          <section aria-label="Capability filters">
            <div className="models-filters-heading">
              <h2>Capability</h2>
              {categories.length > 0 && <button type="button" className="models-clear-capabilities" onClick={() => { setCategories([]); setPage(1) }}>Clear</button>}
            </div>
            {capabilityGroups.map(({ name, categories: options }) => {
              const count = filters ? options.reduce((total, category) => total + (filters.capabilities[category] ?? 0), 0) : undefined
              return (
                <details className="models-filter-group" key={name}>
                  <summary><StudioIcon name={name === 'Audio' ? 'waveform' : name === 'Image' ? 'image' : 'video'} /><span>{name}</span><small>{count?.toLocaleString()}</small><StudioIcon name="right" size={13} /></summary>
                  <ul aria-label={`${name} capabilities`}>
                    {options.map((category) => <li key={category}><label>
                      <input type="checkbox" checked={categories.includes(category)} onChange={() => toggleCategory(category)} />
                      <span>{capabilityLabel(category)}</span><small>{filters?.capabilities[category]?.toLocaleString()}</small>
                    </label></li>)}
                  </ul>
                </details>
              )
            })}
          </section>
          <div className="models-switches">
            <label><input type="checkbox" role="switch" checked={favoritesOnly} onChange={(event) => { setFavoritesOnly(event.target.checked); setPage(1) }} />Favorites only</label>
          </div>
        </aside>

        <section className="models-results" aria-label="Model results" ref={results} tabIndex={-1}>
          <div className="models-toolbar">
            <p className="models-count" role="status">
              {!current && 'Loading models…'}
              {current?.error && 'Results unavailable'}
              {data && `Showing ${data.models.length.toLocaleString()} of ${data.total.toLocaleString()} results`}
            </p>
            <div className="models-controls">
              <StudioSelect className="models-page-size" label="Models per page" icon={<span className="models-control-label">Per page</span>} value={String(limit)} options={catalogPageSizes.map((size) => ({ value: String(size), label: String(size) }))} onChange={(value) => { setLimit(Number(value)); setPage(1) }} />
              <StudioSelect className="models-sort" label="Sort models" icon={<span className="models-control-label">Sort</span>} value={sort} options={[{ value: 'recent', label: 'Recently added' }, { value: 'name', label: 'Name' }]} onChange={(value) => { setSort(value); setPage(1) }} />
            </div>
            <button type="button" className="models-mobile-filter" aria-expanded={filtersOpen} aria-controls="models-capability-filters" onClick={() => setFiltersOpen(!filtersOpen)}>
              <StudioIcon name="filter" />Filters {filterCount > 0 && <span>{filterCount}</span>}
            </button>
          </div>

          {!current ? <div className="models-grid" aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => <div className="models-placeholder" key={index}><span /><span /><span /></div>)}
          </div> : current.error ? <div className="models-state">
            <p role="alert">{current.error}</p><button type="button" className="fc-secondary" onClick={() => setRetry(retry + 1)}>Try again</button>
          </div> : data?.models.length ? <div className="models-grid">
            {data.models.map((model, index) => <ModelCard key={model.id} model={model} eager={index < 3} favorite={favorites.has(model.id)} onFavorite={toggleFavorite} />)}
          </div> : <div className="models-state">
            <StudioIcon name="search" size={24} /><p>{emptyMessage}</p>
            {(query || filterCount > 0 || page > 1) && <button type="button" className="fc-secondary" onClick={() => { changeQuery(''); setCategories([]); setFavoritesOnly(false) }}>{favoritesEmpty ? 'Show all models' : 'Reset search and filters'}</button>}
          </div>}
          {data && <CatalogPagination data={data} first={first} last={last} onPage={changePage} />}
        </section>
      </div>
    </>
  )
}
