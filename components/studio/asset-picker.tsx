'use client'

import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { AssetThumbnail, mediaTypes } from '@/app/assets/asset-media'
import { assetStorageEndpoint } from '@/lib/asset-cloud-client'
import { assetEntityTypes, type AssetEntityType } from '@/lib/asset-entities'
import { readLibrary, syncCloudAssets, type Asset, type AssetType, type CloudAsset, type Library } from '@/lib/asset-library'
import { sameInput } from './prompt-references'
import { StudioIcon } from './studio-icons'
import { StudioSelect } from './studio-select'
import './asset-picker.css'

type View = 'selected' | 'media' | 'favorites' | 'uploads' | AssetEntityType
type MediaKind = '' | 'image' | 'video' | 'audio'
const views = [
  { id: 'media', label: 'All media', icon: 'grid' },
  { id: 'favorites', label: 'Favorites', icon: 'favorite' },
  { id: 'uploads', label: 'Uploads', icon: 'uploadFile' },
] as const
const mediaFilters = Object.entries(mediaTypes) as [AssetType, (typeof mediaTypes)[AssetType]][]
const sourceFilters = [{ id: 'upload', label: 'Uploads' }, { id: 'generation', label: 'Outputs' }] as const
const groupOptions = [{ value: 'none', label: 'None' }, { value: 'date', label: 'Date' }]
const sortOptions = [{ value: 'recent', label: 'Most recent' }, { value: 'oldest', label: 'Oldest' }, { value: 'name', label: 'Name' }]
const entityTypes = Object.keys(assetEntityTypes) as AssetEntityType[]
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

function toggleFilter<T>(values: T[], value: T) {
  return values.includes(value) ? values.filter((entry) => entry !== value) : [...values, value]
}

export function AssetPicker({ anchor, kind, limit, attached, accepts, onSelect, onClose }: {
  anchor: RefObject<HTMLButtonElement | null>
  kind: MediaKind
  limit: number
  attached: (File | string)[]
  accepts: (asset: Asset) => boolean
  onSelect: (assets: Asset[]) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const title = useId()
  const [library, setLibrary] = useState<Library>()
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [full, setFull] = useState(false)
  const [query, setQuery] = useState('')
  const [view, setView] = useState<View>('media')
  const [types, setTypes] = useState<AssetType[]>([])
  const [tags, setTags] = useState<string[]>([])
  const [sources, setSources] = useState<Asset['source'][]>(['upload', 'generation'])
  const [sort, setSort] = useState('recent')
  const [group, setGroup] = useState('date')
  const [size, setSize] = useState('m')
  const [chosen, setChosen] = useState<string[]>([])

  useLayoutEffect(() => {
    const element = dialog.current
    if (!element) return
    const trigger = anchor.current
    element.showModal()
    return () => { element.close(); trigger?.focus() }
  }, [anchor])

  useLayoutEffect(() => {
    const element = dialog.current
    if (!element) return
    search.current?.focus()
    if (full) return
    function position() {
      if (!element) return
      const box = anchor.current?.getBoundingClientRect()
      element.style.setProperty('--picker-left', Math.max(12, Math.min(box?.left ?? 12, window.innerWidth - element.offsetWidth - 12)) + 'px')
      element.style.setProperty('--picker-top', Math.max(12, Math.min((box?.bottom ?? 12) + 4, window.innerHeight - element.offsetHeight - 12)) + 'px')
    }
    position()
    window.addEventListener('resize', position)
    return () => window.removeEventListener('resize', position)
  }, [anchor, full])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      try {
        const fallback = await readLibrary()
        if (!signal.aborted) setLibrary(fallback)
        const response = await fetch(assetStorageEndpoint, { cache: 'no-store', signal })
        if (!response.ok) throw new Error('Asset storage unavailable')
        const { mode, assets, deletedIds } = await response.json() as { mode: string; assets: CloudAsset[]; deletedIds?: string[] }
        if (mode === 'r2' && !signal.aborted) {
          await syncCloudAssets(assets, deletedIds)
          const updated = await readLibrary()
          if (!signal.aborted) setLibrary(updated)
        }
      } catch {
        if (!signal.aborted) setLoadError(true)
      } finally {
        if (!signal.aborted) setLoading(false)
      }
    }
    void load()
    return () => controller.abort()
  }, [])

  const assets = library?.assets ?? []
  const entities = library?.entities ?? []
  const compatibleMedia = assets.filter((asset) => !kind || asset.type === kind)
  const availableTags = [...new Set(compatibleMedia.flatMap((asset) => asset.tags ?? []))].sort()
  const counts = {
    selected: attached.length,
    favorites: compatibleMedia.filter((asset) => asset.favorite).length,
    uploads: compatibleMedia.filter((asset) => asset.source === 'upload').length,
  }
  const quickViews = [{ id: 'selected', label: 'Selected', icon: 'check' } as const, ...views]
  const activeQuickView = quickViews.find(({ id }) => id === view) ?? views[0]
  const filtersActive = types.length > 0 || tags.length > 0 || sources.length < sourceFilters.length
  const scopedEntities = entities.filter((entity) => entity.type === view)
  const references = new Set(scopedEntities.flatMap((entity) => entity.referenceIds))
  const terms = query.toLowerCase().trim().split(/\s+/)
  const matches = compatibleMedia.filter((asset) => {
    if ((types.length && !types.includes(asset.type)) || !sources.includes(asset.source)) return false
    if (tags.length && !tags.some((tag) => asset.tags?.includes(tag))) return false
    if (view === 'selected' && !attached.some((input) => sameInput(input, 'file' in asset ? asset.file : asset.url))) return false
    if (view === 'favorites' && !asset.favorite || view === 'uploads' && asset.source !== 'upload') return false
    if (view in assetEntityTypes && !references.has(asset.id)) return false
    const text = [asset.name, 'filename' in asset ? asset.filename : undefined, ...(asset.tags ?? []),
      ...scopedEntities.filter((entity) => entity.referenceIds.includes(asset.id)).map((entity) => entity.name)].join(' ').toLowerCase()
    return terms.every((term) => text.includes(term))
  }).sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name)
    : sort === 'oldest' ? a.created.localeCompare(b.created) : b.created.localeCompare(a.created))
  const groups = new Map<string, Asset[]>()
  for (const asset of matches) {
    const date = new Date(asset.created)
    const label = full && group === 'date' && Number.isFinite(+date) ? dateFormat.format(date) : ''
    const items = groups.get(label)
    if (items) items.push(asset)
    else groups.set(label, [asset])
  }
  const selected = chosen.map((id) => assets.find((asset) => asset.id === id)).filter((asset): asset is Asset => Boolean(asset && accepts(asset)))
  const viewLabel = view in assetEntityTypes ? assetEntityTypes[view as AssetEntityType].title : activeQuickView.label

  function select(asset: Asset) {
    if (!full) onSelect([asset])
    else setChosen((current) => current.includes(asset.id) ? current.filter((id) => id !== asset.id)
      : limit === 1 ? [asset.id] : current.length < limit ? [...current, asset.id] : current)
  }

  return <dialog ref={dialog} className={`fc-asset-picker ${full ? 'fc-asset-picker-full' : 'fc-asset-picker-quick'}`}
    aria-labelledby={title} onCancel={(event) => { event.preventDefault(); onClose() }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <div className="fc-asset-picker-frame">
      {full && <header className="fc-asset-picker-header"><h2 id={title}>false.ai Assets</h2>
        <button type="button" aria-label="Close Assets" onClick={onClose}><StudioIcon name="close" /></button>
      </header>}
      {!full && <h2 id={title} className="fc-visually-hidden">Search assets</h2>}
      <div className="fc-asset-picker-layout">
        {full && <nav aria-label="Asset library">
          {views.map(({ id, label, icon }) => <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>
            <StudioIcon name={icon} size={20} /> {label}
            {id !== 'media' && <small>{counts[id]}</small>}
          </button>)}
          <div className="fc-asset-picker-nav-heading">Entities</div>
          {entityTypes.map((id) => <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>
            <StudioIcon name={id} size={20} /> {assetEntityTypes[id].title} <small>{entities.filter((entity) => entity.type === id).length}</small>
          </button>)}
        </nav>}
        <section className="fc-asset-picker-panel">
          {full && <div className="fc-asset-picker-toolbar">
            <h3>{viewLabel}</h3>
            <StudioSelect label={`Group by ${groupOptions.find(({ value }) => value === group)?.label}`} value={group}
              options={groupOptions} onChange={setGroup} menuAlign="end" icon={<span className="fc-select-prefix">Group by</span>} />
            <StudioSelect label={`Sort by ${sortOptions.find(({ value }) => value === sort)?.label}`} value={sort}
              options={sortOptions} onChange={setSort} menuAlign="end" icon={<span className="fc-select-prefix">Sort by</span>} />
            <div className="fc-asset-picker-sizes" role="group" aria-label="Thumbnail size">
              {Object.entries({ s: 'Small', m: 'Medium', l: 'Large' }).map(([id, label]) =>
                <button key={id} type="button" aria-label={label} aria-pressed={size === id} onClick={() => setSize(id)}>{id.toUpperCase()}</button>)}
            </div>
          </div>}
          <div className="fc-asset-picker-search">
            <label><StudioIcon name="search" /><input ref={search} aria-label="Search assets" placeholder={full ? 'Search assets' : 'Search assets...'} value={query}
              onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault() }} /></label>
            {!full && <DropdownMenu.Root modal={false}>
              <DropdownMenu.Trigger className="fc-picker-source" type="button">
                <StudioIcon name={activeQuickView.icon} size={14} /> {activeQuickView.label} <StudioIcon name="down" size={14} />
              </DropdownMenu.Trigger>
              <DropdownMenu.Content className="fc-picker-menu" align="end" sideOffset={8} collisionPadding={8}>
                {quickViews.map(({ id, label, icon }) => <DropdownMenu.Item className="fc-picker-menu-row" key={id} onSelect={() => setView(id)}>
                  <StudioIcon name={icon} /> {label}
                  {id !== 'media' && <span className="fc-picker-menu-count">{counts[id]}</span>}
                </DropdownMenu.Item>)}
              </DropdownMenu.Content>
            </DropdownMenu.Root>}
            <DropdownMenu.Root modal={false}>
              <DropdownMenu.Trigger className="fc-picker-filter" type="button" aria-label="Filters" data-active={filtersActive || undefined}>
                <StudioIcon name="filter" />
              </DropdownMenu.Trigger>
              <DropdownMenu.Content className="fc-picker-menu fc-picker-filter-menu" align="end" sideOffset={8} collisionPadding={8}>
                <DropdownMenu.Label data-picker-label>Tags</DropdownMenu.Label>
                {availableTags.length ? availableTags.map((tag) => <DropdownMenu.CheckboxItem className="fc-picker-menu-row" key={tag}
                  checked={tags.includes(tag)} onCheckedChange={() => setTags((current) => toggleFilter(current, tag))} onSelect={(event) => event.preventDefault()}>
                  <DropdownMenu.ItemIndicator><StudioIcon name="check" size={14} /></DropdownMenu.ItemIndicator>{tag}
                </DropdownMenu.CheckboxItem>) : <div className="fc-picker-no-tags">No tags</div>}
                <DropdownMenu.Separator />
                <DropdownMenu.Label data-picker-label>Types</DropdownMenu.Label>
                {mediaFilters.filter(([id]) => !kind || kind === id).map(([id, { title, icon }]) =>
                  <DropdownMenu.CheckboxItem className="fc-picker-menu-row" key={id} checked={types.includes(id)}
                    onCheckedChange={() => setTypes((current) => toggleFilter(current, id))} onSelect={(event) => event.preventDefault()}>
                    <DropdownMenu.ItemIndicator><StudioIcon name="check" size={14} /></DropdownMenu.ItemIndicator>
                    <StudioIcon name={icon} size={14} /> {id === 'model' ? '3D models' : `${title}s`}
                  </DropdownMenu.CheckboxItem>)}
                <DropdownMenu.Separator />
                <DropdownMenu.Label data-picker-label>Sources</DropdownMenu.Label>
                {sourceFilters.map(({ id, label }) => <DropdownMenu.CheckboxItem className="fc-picker-menu-row" key={id} checked={sources.includes(id)}
                  onCheckedChange={() => setSources((current) => toggleFilter(current, id))} onSelect={(event) => event.preventDefault()}>
                  <DropdownMenu.ItemIndicator><StudioIcon name="check" size={14} /></DropdownMenu.ItemIndicator>{label}
                </DropdownMenu.CheckboxItem>)}
              </DropdownMenu.Content>
            </DropdownMenu.Root>
          </div>
          <div className={`fc-asset-picker-results fc-asset-picker-size-${size}`}>
            {!matches.length && <p role="status">{loading ? 'Loading assets…' : loadError ? 'Could not load assets from storage.'
              : view === 'selected' && !query && !filtersActive ? 'No selected assets.' : 'No matching assets.'}</p>}
            {Array.from(groups, ([label, entries]) => <div key={label}>
              {label && <h4>{label}</h4>}
              <div className="fc-asset-picker-grid">
                {entries.map((asset) => {
                  const pressed = view === 'selected' || chosen.includes(asset.id)
                  const compatible = accepts(asset)
                  return <button key={asset.id} type="button" aria-pressed={full || pressed ? pressed : undefined}
                    aria-label={`Select ${asset.name}`} title={compatible ? asset.name : 'This asset cannot be used in this field.'}
                    disabled={view === 'selected' || !compatible || (full && limit > 1 && !pressed && selected.length >= limit)} onClick={() => select(asset)}>
                    <AssetThumbnail asset={asset} />
                    <span className="fc-asset-picker-name">{asset.name}</span>
                    {pressed && <span className="fc-asset-picker-check"><StudioIcon name="check" size={13} /></span>}
                  </button>
                })}
              </div>
            </div>)}
          </div>
        </section>
      </div>
      <footer className="fc-asset-picker-footer">
        {full ? <>
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="button" className="fc-picker-confirm" disabled={!selected.length} onClick={() => onSelect(selected)}>
            Add {selected.length} {selected.length === 1 ? 'asset' : 'assets'}
          </button>
        </> : <button type="button" onClick={() => { if (view === 'selected') setView('media'); setFull(true) }}>Browse full assets</button>}
      </footer>
    </div>
  </dialog>
}
