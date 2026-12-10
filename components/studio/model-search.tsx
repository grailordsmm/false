/* eslint-disable @next/next/no-img-element */
'use client'

import * as Dialog from '@radix-ui/react-dialog'
import * as Tabs from '@radix-ui/react-tabs'
import { Command } from 'cmdk'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CapabilityIcon, CatalogNewIcon, type CapabilityMedium } from '@/app/models/catalog-icons'
import { categoryName, type Model } from '@/lib/fal-catalog'
import { isMediaCategory } from '@/lib/model-catalog'
import { searchFamilies, type ModelSearchHome, type SearchFamily } from '@/lib/model-search'
import { readApi } from './catalog'
import { PickerIcon } from './model-picker'
import { StudioIcon } from './studio-icons'
import { useModelSearch } from './use-model-search'
import './model-search.css'

const browseTasks = {
  Image: ['Text to image', 'Image editing', 'Image composition', 'Image relighting', 'Image layers', 'Mask editing', 'Upscale image'],
  Video: ['Image to video', 'Reference to video', 'Text to video', 'Video editing', 'Extend video'],
  Audio: ['Text to speech', 'Text to audio', 'Audio to audio', 'Voice cloning', 'Speech to text'],
  '3D': ['Text to 3D', 'Image to 3D', '3D texture'],
  More: ['Remove background', 'Object detection', 'Image segmentation', 'OCR'],
}

type HistoryEntry = { type: 'query'; query: string; family?: SearchFamily } |
  { type: 'model'; model: Pick<Model, 'id' | 'name' | 'category'> }

const historyKey = 'false.ai:model-search-history'
const historyLimit = 5

function historyEntryKey(entry: HistoryEntry) {
  return entry.type === 'model' ? `model:${entry.model.id}` : `query:${entry.query.toLowerCase()}`
}

function readHistory(): HistoryEntry[] {
  try {
    const entries: HistoryEntry[] = JSON.parse(localStorage.getItem(historyKey) ?? '[]')
    if (!Array.isArray(entries)) return []
    return entries.filter((entry) => entry?.type === 'query'
      ? typeof entry.query === 'string' && entry.query.trim() && entry.query.length <= 160
      : entry?.type === 'model' && typeof entry.model?.id === 'string' &&
        /^[\w.-]+(?:\/[\w.-]+)+$/.test(entry.model.id) &&
        entry.model.id.split('/').every((part) => part !== '.' && part !== '..') &&
        typeof entry.model.name === 'string' && typeof entry.model.category === 'string').slice(0, historyLimit)
  } catch { return [] }
}

function CatalogModelRow({ model, newSince, onSelect }: { model: Model; newSince: number; onSelect: (model: Model) => void }) {
  const media = isMediaCategory(model.category) ? model.category.split('-to-') as [CapabilityMedium, CapabilityMedium] : undefined
  const capability = media?.map(categoryName).join('-to-') || categoryName(model.category)
  const isNew = model.date && Date.parse(model.date) >= newSince

  return <Command.Item className="fc-search-model-row" value={`model:${model.id}`} title={model.id} onSelect={() => onSelect(model)}>
    <PickerIcon model={model} />
    <span className="fc-search-model-name">{model.name}</span>
    <code>{model.id}</code>
    {isNew && <span className="fc-search-badge">New</span>}
    {capability && <span className="fc-model-capability" data-output={media?.[1]}>
      {media && <CapabilityIcon medium={media[0]} />}{capability}{media && <CapabilityIcon medium={media[1]} />}
    </span>}
  </Command.Item>
}

function SearchCatalog({ selectModel }: { selectModel: (model: Model) => void }) {
  const [newSince] = useState(() => Date.now() - 7 * 86_400_000)
  const [history, setHistory] = useState(readHistory)
  const [query, setQuery] = useState('')
  const [family, setFamily] = useState<SearchFamily>()
  const [home, setHome] = useState<ModelSearchHome>()
  const [homeError, setHomeError] = useState('')
  const [homeAttempt, setHomeAttempt] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const allResults = useRef<HTMLAnchorElement>(null)
  const term = query.trim()
  const { current, retry } = useModelSearch(term, Boolean(term), { family, preview: true })
  const total = current?.page?.total ?? 0
  const catalogParams = new URLSearchParams({ q: term, scope: 'all' })
  if (family) catalogParams.set('family', family)

  useEffect(() => {
    const controller = new AbortController()
    void readApi<ModelSearchHome>('/api/models?view=search-home', controller.signal).then((data) => {
      if (!controller.signal.aborted) setHome(data)
    }).catch((failure) => {
      if (!controller.signal.aborted) setHomeError(failure instanceof Error ? failure.message : 'Could not load models.')
    })
    return () => controller.abort()
  }, [homeAttempt])

  function saveHistory(entries: HistoryEntry[]) {
    setHistory(entries)
    try { localStorage.setItem(historyKey, JSON.stringify(entries)) }
    catch { /* Search remains usable when storage is unavailable. */ }
  }

  function remember(...entries: HistoryEntry[]) {
    const keys = new Set(entries.map(historyEntryKey))
    saveHistory([...entries, ...history.filter((entry) => !keys.has(historyEntryKey(entry)))].slice(0, historyLimit))
  }

  function changeQuery(value: string, scope?: SearchFamily) {
    setQuery(value)
    setFamily(scope)
    if (value.trim() === term && scope === family) return
    if (list.current) list.current.scrollTop = 0
  }

  function browse(value: string, scope?: SearchFamily) {
    remember({ type: 'query', query: value, family: scope })
    changeQuery(value, scope)
    input.current?.focus()
  }

  function chooseModel(model: Model) {
    const { id, name, category } = model
    const entry: HistoryEntry = { type: 'model', model: { id, name, category } }
    if (term) remember(entry, { type: 'query', query: term, family })
    else remember(entry)
    selectModel(model)
  }

  return <Command className="fc-search-catalog" label="Search models, use cases and more" shouldFilter={false} loop
    onKeyDown={(event) => {
      if (event.key !== 'Enter' || !event.shiftKey || event.nativeEvent.isComposing || !allResults.current) return
      event.preventDefault()
      allResults.current.click()
    }}>
    <div className="fc-search-input">
      <StudioIcon name="search" size={20} />
      <Command.Input ref={input} placeholder="Search models, use cases and more" maxLength={160} value={query} onValueChange={changeQuery} />
      {query && <button className="fc-search-clear-input" type="button" aria-label="Clear search"
        onKeyDown={(event) => event.stopPropagation()} onClick={() => { changeQuery(''); input.current?.focus() }}><StudioIcon name="close" /></button>}
    </div>

    <Command.List ref={list} className="fc-search-catalog-list" label={term ? 'Search results' : 'Model catalog'}>
      {term ? <Command.Group className="fc-search-section fc-search-models" heading="Models">
        {current?.page?.models.map((model) => <CatalogModelRow key={model.id} model={model} newSince={newSince} onSelect={chooseModel} />)}
        {!current && <p className="fc-search-message" role="status">Searching models…</p>}
        {current?.page?.models.length === 0 && <p className="fc-search-message" role="status">No matching models.</p>}
        {current?.error && <div className="fc-search-message"><p role="alert">{current.error}</p>
          <button type="button" onKeyDown={(event) => event.stopPropagation()} onClick={retry}>Try again</button>
        </div>}
      </Command.Group> : <>
        <Command.Group className="fc-search-section fc-search-featured" aria-label="Featured">
          {searchFamilies.map(({ id, label, provider, badge, prefix }) => {
            const featured = home?.featured.find((entry) => entry.id === id)
            return <Command.Item className="fc-search-feature" key={id} value={`family:${id}`} onSelect={() => browse(label, id)}>
              <span className="fc-search-feature-icon">
                <PickerIcon model={{ id: prefix, category: '' }} />
                {featured?.thumbnail && <img src={featured.thumbnail} alt="" onError={(event) => { event.currentTarget.hidden = true }} />}
              </span>
              <span className="fc-search-feature-details">
                <span>{label} <span className="fc-search-badge" data-trending={badge === 'Trending'}>
                  {badge === 'Trending' ? <CatalogNewIcon /> : <StudioIcon name="generate" size={10} />}{badge}
                </span></span>
                <small><span>{provider}</span>{featured && <span> · {featured.count} {featured.count === 1 ? 'model' : 'models'}</span>}</small>
              </span>
            </Command.Item>
          })}
        </Command.Group>

        <Command.Group className="fc-search-section" heading={<><StudioIcon name="duration" size={12} /> Recent searches</>}>
          {history.length ? <>
            <div className="fc-search-history">
              {history.map((entry) => <Command.Item className="fc-search-history-item" key={historyEntryKey(entry)} value={historyEntryKey(entry)}
                title={entry.type === 'model' ? entry.model.id : entry.query}
                onSelect={() => entry.type === 'model' ? chooseModel({ ...entry.model, description: '' }) : browse(entry.query, entry.family)}>
                {entry.type === 'model' ? <PickerIcon model={entry.model} /> : <StudioIcon name="search" size={14} />}
                <span>{entry.type === 'model' ? entry.model.id : entry.query}</span>
              </Command.Item>)}
            </div>
            <div className="fc-search-history-actions"><button type="button" onKeyDown={(event) => event.stopPropagation()}
              onClick={() => { saveHistory([]); input.current?.focus() }}>Clear</button></div>
          </> : <p className="fc-search-empty-history">No recent searches</p>}
        </Command.Group>

        <Command.Group className="fc-search-section" heading="Browse models">
          <Tabs.Root defaultValue="Image">
            <Tabs.List className="fc-search-tabs" aria-label="Model categories" onKeyDown={(event) => event.stopPropagation()}>
              {Object.keys(browseTasks).map((category) => <Tabs.Trigger key={category} value={category}>{category}</Tabs.Trigger>)}
            </Tabs.List>
            {Object.entries(browseTasks).map(([category, tasks]) => <Tabs.Content className="fc-search-tasks" key={category} value={category} tabIndex={-1}>
              {tasks.map((task) => <Command.Item className="fc-search-task" key={task} value={`task:${task}`} onSelect={() => browse(task)}>
                {task} <StudioIcon name="right" size={12} />
              </Command.Item>)}
            </Tabs.Content>)}
          </Tabs.Root>
        </Command.Group>

        <Command.Group className="fc-search-section fc-search-models" heading="Recently added">
          {home?.recent.map((model) => <CatalogModelRow key={model.id} model={model} newSince={newSince} onSelect={chooseModel} />)}
          {!home && !homeError && <p className="fc-search-message" role="status">Loading recent models…</p>}
          {home?.recent.length === 0 && <p className="fc-search-message">No recent models.</p>}
          {homeError && <div className="fc-search-message"><p role="alert">{homeError}</p>
            <button type="button" onKeyDown={(event) => event.stopPropagation()}
              onClick={() => { setHomeError(''); setHomeAttempt((count) => count + 1) }}>Try again</button>
          </div>}
        </Command.Group>
      </>}
    </Command.List>

    <div className="fc-search-footer" onKeyDown={(event) => event.stopPropagation()}>
      {total > 0 && <>
        <a ref={allResults} className="fc-search-all-results" href={`/models?${catalogParams}`}
          aria-keyshortcuts="Shift+Enter" onClick={() => remember({ type: 'query', query: term, family })}>
          View all results ({total.toLocaleString()}) <StudioIcon name="right" size={14} />
        </a>
        <kbd className="fc-search-all-shortcut" aria-hidden="true">⇧ ↵</kbd>
      </>}
      <span>Open <kbd>↵</kbd></span>
      <Dialog.Close type="button" aria-label="Exit search">Exit <kbd>ESC</kbd></Dialog.Close>
    </div>
  </Command>
}

export function ModelSearch({ children, onSelect }: { children: ReactNode; onSelect?: (model: Model) => void }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return
      if (!open && document.querySelector('dialog[open], [role="dialog"][data-state="open"]')) return
      event.preventDefault()
      setOpen(true)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  function openPage(href: string) {
    setOpen(false)
    router.push(href)
  }

  function selectModel(model: Model) {
    if (onSelect) {
      setOpen(false)
      onSelect(model)
    } else openPage('/models/' + model.id.split('/').map(encodeURIComponent).join('/'))
  }

  return <Dialog.Root open={open} onOpenChange={setOpen}>
    <Dialog.Trigger type="button" className="fc-search-button" aria-label="Search models">{children}</Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className="fc-model-search-backdrop" />
      <Dialog.Content className="fc-model-search-dialog" aria-describedby={undefined}>
        <Dialog.Title className="fc-visually-hidden">Search false.ai</Dialog.Title>
        <SearchCatalog selectModel={selectModel} />
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
}
