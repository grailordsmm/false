'use client'

import * as Dialog from '@radix-ui/react-dialog'
import { Trash2 } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { StudioHeader } from '@/components/studio/reference'
import { StudioIcon } from '@/components/studio/studio-icons'
import { readSavedRuns } from '@/components/studio/runs'
import { StudioSelect } from '@/components/studio/studio-select'
import { assetEntityTypes, type AssetEntity, type AssetEntityType } from '@/lib/asset-entities'
import { assetStorageEndpoint } from '@/lib/asset-cloud-client'
import { assetFileType } from '@/lib/asset-file'
import { createCollection, importAssets, readLibrary, removeAsset, removeCollection, removeEntity, saveCollection, saveEntity, saveGeneratedAssets, subscribeToAssets, syncAssetFiles, syncCloudAssets, updateAsset, type Asset, type AssetCollection, type AssetType, type Library } from '@/lib/asset-library'
import { EntityEditor } from './asset-entity-editor'
import { AssetCard, AssetPreview, AssetThumbnail, downloadImages, mediaTypes } from './asset-media'

const views = {
  home: { title: 'Home', href: '/assets', icon: 'libraryHome' },
  all: { title: 'All media', href: '/assets/all', icon: 'grid' },
  collections: { title: 'Collections', href: '/assets/collections', icon: 'collections' },
  favorites: { title: 'Favorites', href: '/assets/favorites', icon: 'favorite' },
} as const
export type AssetsView = keyof typeof views | 'entities'
const entityTypes = Object.keys(assetEntityTypes) as AssetEntityType[]
const mediaFilters = Object.entries(mediaTypes) as [AssetType, (typeof mediaTypes)[AssetType]][]
const collectionHref = (id: string) => `/assets/collections/${id}`
const entityHref = (type: AssetEntityType) => `/assets/entities/${type}`

type StorageStatus = { mode: 'checking' | 'local' | 'r2' } | { mode: 'error'; error: string }

function AssetsDialog({ title, children, onClose, confirmation, pending = false }: { title: string; children: React.ReactNode; onClose: () => void; confirmation?: React.ReactNode; pending?: boolean }) {
  return <Dialog.Root open onOpenChange={(open) => { if (!open && !pending) onClose() }}>
    <Dialog.Overlay className="assets-dialog-overlay" />
    <Dialog.Content className="assets-dialog" {...(confirmation ? { role: 'alertdialog' } : { 'aria-describedby': undefined })}>
      <div className="assets-dialog-heading">
        <Dialog.Title>{title}</Dialog.Title>
        {confirmation && <Dialog.Description className="assets-dialog-description">{confirmation}</Dialog.Description>}
      </div>
      <Dialog.Close className="assets-icon assets-dialog-close" aria-label="Close" disabled={pending}><StudioIcon name="close" /></Dialog.Close>
      {children}
    </Dialog.Content>
  </Dialog.Root>
}

export function AssetsLibrary({ view, collectionId, entityType }: { view: AssetsView; collectionId?: string; entityType?: AssetEntityType }) {
  const router = useRouter()
  const [library, setLibrary] = useState<Library>()
  const [loadError, setLoadError] = useState('')
  const [status, setStatus] = useState<{ text: string; error?: boolean }>()
  const [sidebar, setSidebar] = useState<boolean>()
  const [query, setQuery] = useState('')
  const [type, setType] = useState<AssetType | ''>('')
  const [source, setSource] = useState('')
  const [tag, setTag] = useState('')
  const [sort, setSort] = useState('recent')
  const [group, setGroup] = useState('date')
  const [selected, setSelected] = useState<string>()
  const [deleteTarget, setDeleteTarget] = useState<Asset>()
  const [deletingAsset, setDeletingAsset] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [editing, setEditing] = useState<AssetCollection | 'new'>()
  const [entityEditor, setEntityEditor] = useState<{ entity?: AssetEntity; type?: AssetEntityType }>()
  const [storage, setStorage] = useState<StorageStatus>({ mode: 'checking' })
  const [deleting, setDeleting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const upload = useRef<HTMLInputElement>(null)
  const folder = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    const seed = saveGeneratedAssets(readSavedRuns()).catch(() => {
      if (!controller.signal.aborted) setStatus({ text: 'Could not import generations from run history.', error: true })
    })
    void (async () => {
      try {
        const response = await fetch(assetStorageEndpoint, { signal: controller.signal })
        const { mode, assets, deletedIds, error } = await response.json()
        if (!response.ok) throw new Error(error ?? 'Could not check R2 storage.')
        if (mode === 'r2') await syncCloudAssets(assets, deletedIds)
        if (!controller.signal.aborted) setStorage({ mode: mode === 'r2' ? 'r2' : 'local' })
        if (mode !== 'r2') return
      } catch (error) {
        if (!controller.signal.aborted) setStorage({ mode: 'error', error: error instanceof Error ? error.message : 'Could not check R2 storage.' })
        return
      }
      if (controller.signal.aborted) return
      await seed
      try {
        const failures = await syncAssetFiles()
        if (failures && !controller.signal.aborted) setStatus({ text: `Could not copy ${failures} existing ${failures === 1 ? 'file' : 'files'} to R2. Available files will retry when you reopen Assets.`, error: true })
      } catch {
        if (!controller.signal.aborted) setStatus({ text: 'Could not sync existing files to R2.', error: true })
      }
    })()
    return () => controller.abort()
  }, [])

  useEffect(() => {
    let active = true
    let revision = 0
    if (folder.current) folder.current.webkitdirectory = true
    const refresh = () => {
      const current = ++revision
      void readLibrary().then((result) => {
        if (active && current === revision) { setLibrary(result); setLoadError('') }
      }, () => {
        if (active && current === revision) setLoadError('Could not open the local asset library.')
      })
    }
    const unsubscribe = subscribeToAssets(refresh)
    refresh()
    return () => { active = false; unsubscribe() }
  }, [])

  const assets = library?.assets ?? []
  const entities = library?.entities ?? []
  const collections = (library?.collections ?? []).toSorted((a, b) => a.name.localeCompare(b.name))
  const collection = collections.find(({ id }) => id === collectionId)
  const activeAsset = assets.find(({ id }) => id === selected)
  const term = query.trim().toLowerCase()
  const collectionsIndex = view === 'collections' && !collectionId
  const home = view === 'home' && !term && !type
  const entitySection = entityType && assetEntityTypes[entityType]
  const sectionTitle = entitySection ? entitySection.title : collection?.name ?? (view === 'entities' ? 'Entities' : collectionId ? 'Collection' : views[view].title)
  const searchLabel = entitySection ? `Search ${entitySection.title.toLowerCase()}` : collectionsIndex ? 'Search collections' : 'Search media'
  const uploadDisabled = busy || storage.mode !== 'r2'
  const favoriteCount = assets.filter((asset) => asset.favorite).length
  const tags = [...new Set(assets.flatMap((asset) => asset.tags ?? []))].sort()
  const scopedAssets = assets.filter((asset) => (!collectionId || asset.collectionIds.includes(collectionId)) && (view !== 'favorites' || asset.favorite))
  const visibleAssets = scopedAssets.filter((asset) => {
    const searchable = [asset.name, ...(asset.tags ?? []), ...(asset.source === 'generation' ? [asset.prompt, asset.endpoint] : [])].join(' ').toLowerCase()
    return (!type || asset.type === type) && (!source || asset.source === source) && (!tag || asset.tags?.includes(tag)) && (!term || searchable.includes(term))
  }).sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : (sort === 'oldest' ? 1 : -1) * a.created.localeCompare(b.created))
  const imageAssets = visibleAssets.filter((asset) => asset.type === 'image')
  const groups = new Map<string, Asset[]>()
  for (const asset of home ? visibleAssets.slice(0, 12) : visibleAssets) {
    const date = !home && group === 'date' ? new Date(asset.created).toLocaleDateString(undefined, { dateStyle: 'long' }) : ''
    const rows = groups.get(date)
    if (rows) rows.push(asset)
    else groups.set(date, [asset])
  }

  async function act(action: () => Promise<void>) {
    setStatus(undefined)
    try { await action() }
    catch (error) { setStatus({ text: error instanceof Error ? error.message : 'Could not update the library.', error: true }) }
  }

  function confirmAssetDeletion(asset: Asset) {
    setDeleteError('')
    setDeleteTarget(asset)
  }

  async function deleteSelectedAsset() {
    if (!deleteTarget || deletingAsset) return
    setDeletingAsset(true)
    setDeleteError('')
    try {
      await removeAsset(deleteTarget.id)
      setDeleteTarget(undefined)
      setSelected(undefined)
      setStatus({ text: 'Media deleted.' })
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Could not delete the media.')
    } finally {
      setDeletingAsset(false)
    }
  }

  function uploadFiles(input: HTMLInputElement, asCollection: boolean) {
    const files = Array.from(input.files ?? [])
    input.value = ''
    if (!files.length || uploadDisabled) return
    setBusy(true)
    void act(async () => {
      const newCollection = asCollection ? createCollection(files[0].webkitRelativePath.split('/')[0] || 'Imported folder') : undefined
      const result = await importAssets(files, newCollection?.id ?? collection?.id, newCollection)
      const count = result.assets.length
      const added = `Added ${count} ${count === 1 ? 'file' : 'files'} to R2.`
      const skipped = result.skipped ? ` Skipped ${result.skipped} unsupported ${result.skipped === 1 ? 'file' : 'files'}.` : ''
      setStatus({ text: `${added}${skipped}${result.failures.length ? ` ${result.failures[0]}` : ''}`, error: Boolean(result.failures.length) })
      if (!result.failures.length && !result.skipped) {
        if (newCollection) router.push(collectionHref(newCollection.id))
        else if (view === 'favorites' || view === 'entities' || collectionsIndex) router.push('/assets/all')
      }
    }).finally(() => setBusy(false))
  }

  async function submitEntity(entity: AssetEntity, files: File[]) {
    const supported = files.filter((file) => assetFileType(file.name, file.type)?.[0] === 'image')
    if (supported.length !== files.length) throw new Error('Choose supported image files for references.')
    const result = supported.length ? await importAssets(supported) : undefined
    const references = [...entity.referenceIds, ...(result?.assets.map(({ id }) => id) ?? [])]
    await saveEntity({ ...entity, referenceIds: references })
    setEntityEditor(undefined)
    if (result?.failures.length) setStatus({ text: `Saved ${entity.name}. ${result.failures[0]}`, error: true })
    else if (entity.type !== entityType) router.push(entityHref(entity.type))
  }

  function submitCollection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const name = String(data.get('name') ?? '').trim()
    if (!name || busy) return
    const next = { ...createCollection(name, String(data.get('description') ?? '')), ...(editing && editing !== 'new' && { id: editing.id }) }
    setBusy(true)
    void act(async () => { await saveCollection(next); setEditing(undefined); router.push(collectionHref(next.id)) }).finally(() => setBusy(false))
  }

  function toggleFavorite(id: string) {
    void act(() => updateAsset(id, (asset) => ({ ...asset, favorite: !asset.favorite })))
  }

  function toggleCollection(assetId: string, id: string) {
    void act(() => updateAsset(assetId, (asset) => ({ ...asset, collectionIds: asset.collectionIds.includes(id)
      ? asset.collectionIds.filter((value) => value !== id) : [...asset.collectionIds, id] })))
  }

  function collectionCards() {
    return <div className="assets-collection-grid">
      <button type="button" className="assets-collection-new" onClick={() => setEditing('new')}>
        <span className="assets-tile-icon"><StudioIcon name="collections" size={19} /></span><strong>New collection</strong><span>Pick assets yourself</span>
      </button>
      {collections.filter(({ name, description }) => home || `${name} ${description}`.toLowerCase().includes(term)).map((item) => (
        <Link className="assets-collection-card" key={item.id} href={collectionHref(item.id)}>
          <span className="assets-tile-icon"><StudioIcon name="collections" size={19} /></span><strong>{item.name}</strong>
          <span>{assets.filter((asset) => asset.collectionIds.includes(item.id)).length} items</span>
        </Link>
      ))}
    </div>
  }

  function mediaGrid() {
    if (loadError) return <div className="assets-empty" role="alert">{loadError}</div>
    if (!library) return <div className="assets-empty" role="status">Loading media…</div>
    if (!groups.size) {
      const filtered = Boolean(term || type || tag || source)
      const title = filtered ? 'No matching media' : collection ? 'No media in this collection' : view === 'favorites' ? 'No favorites yet' : 'Nothing generated yet'
      return <div className="assets-empty">
        <span className="assets-tile-icon">{view === 'favorites' ? <StudioIcon name="favorite" size={18} /> : <StudioIcon name="image" size={18} />}</span>
        <strong>{title}</strong>
        {!filtered && <>
          <p>{collection ? 'Upload media or add items from All media.' : view === 'favorites' ? 'Favorite items in your library to find them here.' : 'Media you generate in false.ai shows up here automatically. You can also upload existing files.'}</p>
          <div className="assets-empty-actions">
            {view !== 'favorites' && <button className="assets-control" type="button" onClick={() => upload.current?.click()} disabled={uploadDisabled}><StudioIcon name="add" size={14} /> Upload media</button>}
            <Link className="assets-control" href={collection || view === 'favorites' ? '/assets/all' : '/models/create'}><StudioIcon name="grid" size={14} /> {collection || view === 'favorites' ? 'Browse media' : 'Generate media'}</Link>
          </div>
        </>}
      </div>
    }
    return [...groups].map(([date, entries]) => <div key={date} className="assets-media-group">
      {date && <h2>{date}</h2>}
      <div className="assets-media-grid">{entries.map((asset) => <AssetCard key={asset.id} asset={asset} onOpen={() => setSelected(asset.id)} onFavorite={() => toggleFavorite(asset.id)} onDelete={() => confirmAssetDeletion(asset)} />)}</div>
    </div>)
  }

  function entityGrid() {
    if (!entityType || !entitySection) return null
    if (loadError) return <div className="assets-empty" role="alert">{loadError}</div>
    if (!library) return <div className="assets-empty" role="status">Loading {entitySection.title.toLowerCase()}…</div>
    const visible = entities.filter((entity) => entity.type === entityType && `${entity.name} ${entity.description}`.toLowerCase().includes(term))
    if (!visible.length) return <div className="assets-empty assets-entity-grid">
      <span className="assets-tile-icon"><StudioIcon name={entityType} size={18} /></span>
      <strong>{term ? `No matching ${entitySection.title.toLowerCase()}` : `No ${entitySection.title.toLowerCase()} yet`}</strong>
      {!term && <><p>Create a reusable {entitySection.singular} from reference images.</p><button type="button" className="assets-primary" onClick={() => setEntityEditor({ type: entityType })}><StudioIcon name="add" size={14} /> New {entitySection.singular}</button></>}
    </div>
    return <div className="assets-collection-grid assets-entity-grid">{visible.map((entity) => {
      const image = entity.referenceIds.map((id) => assets.find((asset) => asset.id === id)).find(Boolean)
      return <button type="button" key={entity.id} className="assets-collection-card assets-entity-card" onClick={() => setEntityEditor({ entity })}>
        {image ? <AssetThumbnail asset={image} /> : <span className="assets-tile-icon"><StudioIcon name={entityType} size={19} /></span>}
        <strong>{entity.name}</strong>{entity.description && <span>{entity.description}</span>}
        <span>{entity.referenceIds.length} {entity.referenceIds.length === 1 ? 'reference image' : 'reference images'}</span>
      </button>
    })}</div>
  }

  return <div className="fc-app assets-app">
    <StudioHeader assetsActive />
    <main className="assets-layout" id="main-content" data-sidebar={sidebar === undefined ? 'auto' : sidebar ? 'open' : 'closed'}>
      <aside className="assets-sidebar" aria-label="Asset library" id="asset-sidebar">
        <div className="assets-sidebar-head"><button type="button" className="assets-icon" aria-label="Close sidebar" onClick={() => setSidebar(false)}><StudioIcon name="sidebarClose" /></button></div>
        <nav className="assets-nav" aria-label="Library views">
          {Object.entries(views).map(([value, { title, href, icon }]) => <Link key={href} href={href} aria-current={value === view && !collectionId ? 'page' : undefined}><StudioIcon name={icon} size={20} /> {title}{value === 'favorites' && <small>{favoriteCount}</small>}</Link>)}
        </nav>
        <div className="assets-side-section">
          <div><span>Entities</span><button type="button" className="assets-icon" aria-label="Create entity" onClick={() => setEntityEditor({})}><StudioIcon name="add" size={16} /></button></div>
          <nav className="assets-nav" aria-label="Entities">{entityTypes.map((value) => {
            return <Link key={value} href={entityHref(value)} aria-current={entityType === value ? 'page' : undefined}><StudioIcon name={value} size={20} /><span>{assetEntityTypes[value].title}</span><small>{entities.filter((entity) => entity.type === value).length}</small></Link>
          })}</nav>
        </div>
        <div className="assets-upload"><button type="button" className="assets-primary" aria-label="Upload media" disabled={uploadDisabled} onClick={() => upload.current?.click()}><StudioIcon name="add" size={16} /> Upload</button><button type="button" className="assets-control" aria-label="Upload folder as collection" title="Upload folder as collection" disabled={uploadDisabled} onClick={() => folder.current?.click()}><StudioIcon name="uploadFolder" /></button></div>
      </aside>
      <div className="assets-main">
        <div className="assets-search-bar">
          <button type="button" className="assets-icon assets-show-sidebar" aria-label="Open sidebar" aria-controls="asset-sidebar" onClick={() => setSidebar(true)}><StudioIcon name="sidebarOpen" /></button>
          <div className="assets-search"><StudioIcon name="search" /><input type="search" aria-label={searchLabel} placeholder={`${searchLabel}…`} value={query} onChange={(event) => setQuery(event.target.value)} /></div>
        </div>
        <div className="assets-content">
          <div className="assets-page-heading"><h1>{home ? 'Home' : view === 'home' ? 'Search results' : sectionTitle}</h1>
            {entitySection && <button type="button" className="assets-primary" onClick={() => setEntityEditor({ type: entityType })}><StudioIcon name="add" size={16} /> New {entitySection.singular}</button>}
            {collection && <div className="assets-toolbar"><button type="button" className="assets-control" onClick={() => setEditing(collection)}>Edit collection</button><button type="button" className="assets-control" onClick={() => setDeleting(true)}>Delete collection</button></div>}
            {(!home && !entitySection && !collectionsIndex && !collectionId) && <div className="assets-toolbar">
              <button type="button" className="assets-control" disabled={!imageAssets.length || downloading} onClick={() => {
                setDownloading(true)
                void act(async () => { const count = await downloadImages(imageAssets); setStatus({ text: `Downloaded ${count} of ${imageAssets.length} images.` }) }).finally(() => setDownloading(false))
              }}><StudioIcon name="download" size={14} /> {downloading ? 'Preparing images…' : 'Download all images'}</button>
              <StudioSelect label="Group by" value={group} onChange={setGroup} icon={<span className="fc-select-prefix">Group by</span>}
                options={[{ value: 'none', label: 'None' }, { value: 'date', label: 'Date' }]} />
              <StudioSelect label="Sort by" value={sort} onChange={setSort} icon={<span className="fc-select-prefix">Sort by</span>}
                options={[{ value: 'recent', label: 'Most recent' }, { value: 'oldest', label: 'Oldest' }, { value: 'name', label: 'Name' }]} />
              <StudioSelect label="Tags" value={tag} onChange={setTag}
                options={[{ value: '', label: 'All tags' }, ...tags.map((value) => ({ value, label: value }))]} />
              <StudioSelect label="Sources" value={source} onChange={setSource}
                options={[{ value: '', label: 'All sources' }, { value: 'generation', label: 'Generations' }, { value: 'upload', label: 'Uploads' }]} />
            </div>}
          </div>
          {status && <p className="assets-status" role={status.error ? 'alert' : 'status'}>{status.text}</p>}
          {storage.mode === 'error' && <p className="assets-status" role="alert">{storage.error}</p>}
          {storage.mode === 'local' && <p className="assets-status" role="status">Set up Cloudflare R2 to upload asset files.</p>}
          {home && <>
            <section className="assets-home-section" aria-label="Collections"><div className="assets-section-heading"><h2><Link href="/assets/collections">Collections <StudioIcon name="right" size={14} /></Link></h2><Link className="assets-control" href="/assets/collections" aria-label="See all collections">See all</Link></div>{collectionCards()}</section>
            <section className="assets-home-section" aria-label="Recently added"><div className="assets-section-heading"><h2><Link href="/assets/all">Recently added <StudioIcon name="right" size={14} /></Link></h2><Link className="assets-control" href="/assets/all" aria-label="See all media">See all</Link></div>{mediaGrid()}</section>
          </>}
          {collectionsIndex && <section className="assets-home-section" aria-label="Collections">{collectionCards()}</section>}
          {entitySection && entityGrid()}
          {!home && !entitySection && !collectionsIndex && (collectionId && library && !collection ? <div className="assets-empty"><strong>Collection unavailable</strong><Link className="assets-control" href="/assets/collections">Back to collections</Link></div> : <>
            {collection?.description && <p className="assets-collection-description">{collection.description}</p>}
            <div className="assets-types" aria-label="Media types"><button type="button" aria-pressed={!type} onClick={() => setType('')}>All types</button>{mediaFilters.map(([value, { title, icon }]) => <button key={value} type="button" aria-pressed={type === value} onClick={() => setType(value)}><StudioIcon name={icon} size={15} /> {title}</button>)}</div>
            {mediaGrid()}
          </>)}
        </div>
      </div>
      <input hidden type="file" multiple accept="image/*,video/*,audio/*,.glb,.gltf,.obj,.stl,.fbx,.ply,.usdz" ref={upload} onChange={(event) => uploadFiles(event.currentTarget, false)} />
      <input hidden type="file" multiple ref={folder} onChange={(event) => uploadFiles(event.currentTarget, true)} />
    </main>
    {entityEditor && <AssetsDialog title={entityEditor.entity ? `Edit ${assetEntityTypes[entityEditor.entity.type].singular}` : entityEditor.type ? `New ${assetEntityTypes[entityEditor.type].singular}` : 'New entity'} onClose={() => setEntityEditor(undefined)}>
      <EntityEditor entity={entityEditor.entity} defaultType={entityEditor.type} images={assets.filter((asset) => asset.type === 'image')} uploadDisabled={uploadDisabled} onSave={submitEntity} onRemove={entityEditor.entity ? async () => {
        await removeEntity(entityEditor.entity!.id)
        setEntityEditor(undefined)
      } : undefined} />
    </AssetsDialog>}
    {editing && <AssetsDialog title={editing === 'new' ? 'New collection' : 'Edit collection'} onClose={() => setEditing(undefined)}>
      <form className="assets-dialog-form" onSubmit={submitCollection}>
        <label>Name<input name="name" required maxLength={100} autoFocus defaultValue={editing === 'new' ? '' : editing.name} /></label>
        <label>Description (optional)<textarea name="description" maxLength={500} defaultValue={editing === 'new' ? '' : editing.description} /></label>
        <div className="assets-dialog-actions"><Dialog.Close className="assets-control">Cancel</Dialog.Close><button type="submit" className="assets-primary" disabled={busy}>{editing === 'new' ? 'Create' : 'Save'}</button></div>
      </form>
    </AssetsDialog>}
    {deleting && collection && <AssetsDialog title="Delete collection?" onClose={() => setDeleting(false)}>
      <p>Delete {collection.name}? Its media will stay in your library.</p>
      <div className="assets-dialog-actions"><Dialog.Close className="assets-control">Cancel</Dialog.Close><button type="button" className="assets-primary" disabled={busy} onClick={() => {
        setBusy(true)
        void act(async () => { await removeCollection(collection.id); setDeleting(false); router.push('/assets/collections') }).finally(() => setBusy(false))
      }}>Delete collection</button></div>
    </AssetsDialog>}
    {activeAsset && !deleteTarget && <AssetsDialog title={activeAsset.name} onClose={() => setSelected(undefined)}>
      <div className="assets-detail"><AssetPreview asset={activeAsset} /><button type="button" className="assets-control" aria-pressed={activeAsset.favorite} onClick={() => toggleFavorite(activeAsset.id)}><StudioIcon name="favorite" size={15} filled={activeAsset.favorite} /> {activeAsset.favorite ? 'Favorited' : 'Favorite'}</button>
        <button type="button" className="assets-control assets-danger" onClick={() => confirmAssetDeletion(activeAsset)}><Trash2 size={15} /> Delete</button>
      </div>
      {collections.length > 0 && <fieldset className="assets-membership"><legend>Collections</legend>{collections.map(({ id, name }) => <label key={id}><input type="checkbox" checked={activeAsset.collectionIds.includes(id)} onChange={() => toggleCollection(activeAsset.id, id)} />{name}</label>)}</fieldset>}
      <form className="assets-tags" onSubmit={(event) => {
        event.preventDefault()
        const value = String(new FormData(event.currentTarget).get('tags') ?? '')
        const newTags = [...new Set(value.split(',').map((item) => item.trim()).filter(Boolean))].slice(0, 20)
        void act(() => updateAsset(activeAsset.id, (asset) => ({ ...asset, tags: newTags })))
      }}><label>Tags<input name="tags" placeholder="Separate tags with commas" defaultValue={activeAsset.tags?.join(', ')} maxLength={300} /></label><button type="submit" className="assets-control">Save tags</button></form>
      {status?.error && <p role="alert">{status.text}</p>}
    </AssetsDialog>}
    {deleteTarget && <AssetsDialog title="Delete media?" confirmation={<>Permanently delete <strong>{deleteTarget.name}</strong> from Assets and Cloudflare R2?</>} pending={deletingAsset} onClose={() => setDeleteTarget(undefined)}>
      {deleteError && <p className="assets-status" role="alert">{deleteError}</p>}
      <div className="assets-dialog-actions">
        <Dialog.Close className="assets-control" disabled={deletingAsset} autoFocus>Cancel</Dialog.Close>
        <button type="button" className="assets-primary" disabled={deletingAsset} onClick={() => void deleteSelectedAsset()}>{deletingAsset ? 'Deleting…' : 'Delete permanently'}</button>
      </div>
    </AssetsDialog>}
  </div>
}
