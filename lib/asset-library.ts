import { mediaFrom } from './media-output'
import { assetFileType, type AssetType } from './asset-file'
import { AssetDeletedError, assetStorageEndpoint, deleteAssetFile, generatedAssetFile, uploadAssetFile } from './asset-cloud-client'
import type { AssetEntity } from './asset-entities'
import type { Run } from '@/components/studio/runs'

export type { AssetType } from './asset-file'
export type CloudAsset = { id: string; name: string; filename: string; type: AssetType; source: Asset['source']; created: string; url: string }
export type Asset = {
  id: string
  name: string
  type: AssetType
  created: string
  favorite: boolean
  collectionIds: string[]
  tags?: string[]
} & ({ source: 'upload'; storage?: 'local'; file: File } | { source: 'upload'; storage: 'r2'; url: string; filename?: string } | { source: 'generation'; storage?: 'r2'; url: string; filename?: string; endpoint: string; prompt: string })

type AssetRecord = Asset | { id: string; deleted: true }
const isActiveAsset = (record: AssetRecord): record is Asset => !('deleted' in record)

export type AssetCollection = { id: string; name: string; description: string }
export type Library = { assets: Asset[]; collections: AssetCollection[]; entities: AssetEntity[] }

const databaseName = 'false.assets.v1'
let database: Promise<IDBDatabase> | undefined
let channel: BroadcastChannel | undefined

function changes() {
  return channel ??= new BroadcastChannel(databaseName)
}

export function subscribeToAssets(listener: () => void) {
  changes().addEventListener('message', listener)
  window.addEventListener(databaseName, listener)
  return () => {
    changes().removeEventListener('message', listener)
    window.removeEventListener(databaseName, listener)
  }
}

function openLibrary() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 2)
    request.onupgradeneeded = ({ oldVersion }) => {
      if (oldVersion < 1) {
        request.result.createObjectStore('assets', { keyPath: 'id' })
        request.result.createObjectStore('collections', { keyPath: 'id' })
      }
      request.result.createObjectStore('entities', { keyPath: 'id' })
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => { db.close(); database = undefined }
      resolve(db)
    }
    request.onerror = () => reject(request.error)
  }).catch((error) => { database = undefined; throw error })
}

function requestResult<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function write(stores: string[], update: (transaction: IDBTransaction) => void) {
  const db = await openLibrary()
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(stores, 'readwrite')
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not save to the library.'))
    try { update(transaction) }
    catch (error) { transaction.abort(); reject(error) }
  })
  window.dispatchEvent(new Event(databaseName))
  changes().postMessage('changed')
}

export async function readLibrary(): Promise<Library> {
  const db = await openLibrary()
  const transaction = db.transaction(['assets', 'collections', 'entities'])
  const [assets, collections, entities] = await Promise.all([
    requestResult<AssetRecord[]>(transaction.objectStore('assets').getAll()),
    requestResult<AssetCollection[]>(transaction.objectStore('collections').getAll()),
    requestResult<AssetEntity[]>(transaction.objectStore('entities').getAll()),
  ])
  return { assets: assets.filter(isActiveAsset), collections, entities }
}

export async function saveGeneratedAssets(runs: Run[]) {
  const assets = runs.flatMap((run): Extract<Asset, { source: 'generation' }>[] => {
    if (run.status !== 'Completed') return []
    const outputs = mediaFrom(run.data)
    const ordered = [...outputs.filter(({ type }) => type !== 'model'), ...outputs.filter(({ type }) => type === 'model')]
    const media = [...new Map(ordered.map((output) => [output.url, output])).values()]
    return media.map(({ url, type }, index) => ({
      id: `run:${run.id}:${index}`,
      name: media.length === 1 ? run.model : `${run.model} ${index + 1}`,
      type, url, endpoint: run.endpoint, prompt: run.prompt, source: 'generation',
      created: run.started, favorite: false, collectionIds: [],
    }))
  })
  if (!assets.length) return
  await write(['assets'], (transaction) => {
    const store = transaction.objectStore('assets')
    for (const asset of assets) {
      const request = store.get(asset.id)
      request.onsuccess = () => {
        const existing = request.result as AssetRecord | undefined
        if (!existing) store.add(asset)
        else if (isActiveAsset(existing) && existing.source === 'generation' && !existing.endpoint) store.put({ ...existing, endpoint: asset.endpoint, prompt: asset.prompt, created: asset.created })
      }
    }
  })
}

export function createCollection(name: string, description = ''): AssetCollection {
  return { id: crypto.randomUUID(), name: name.trim(), description: description.trim() }
}

function cloudAsset(asset: CloudAsset, existing?: Asset, collectionIds: string[] = []): Asset {
  const common = { ...asset, storage: 'r2' as const, favorite: existing?.favorite ?? false, collectionIds: existing?.collectionIds ?? collectionIds, tags: existing?.tags, created: existing?.created ?? asset.created }
  if (asset.source === 'generation') return { ...common, source: 'generation', endpoint: existing?.source === 'generation' ? existing.endpoint : '', prompt: existing?.source === 'generation' ? existing.prompt : '' }
  return { ...common, source: 'upload' }
}

export async function syncCloudAssets(assets: CloudAsset[], deletedIds: string[] = []) {
  await forgetAssets(deletedIds)
  if (!assets.length) return
  await write(['assets'], (transaction) => {
    const store = transaction.objectStore('assets')
    for (const asset of assets) {
      const request = store.get(asset.id)
      request.onsuccess = () => {
        const existing = request.result as AssetRecord | undefined
        if (!existing || (isActiveAsset(existing) && existing.storage !== 'r2')) store.put(cloudAsset(asset, existing))
      }
    }
  })
}

const pendingUploads = new Map<string, Promise<void>>()

function copyAssetFile(asset: Asset) {
  const active = pendingUploads.get(asset.id)
  if (active) return active
  const task = (async () => {
    const file = 'file' in asset ? asset.file : asset.source === 'generation' ? await generatedAssetFile(asset) : undefined
    if (!file) throw new Error('The original file is unavailable.')
    try {
      await syncCloudAssets([await uploadAssetFile(file, asset.id)])
    } catch (error) {
      if (!(error instanceof AssetDeletedError)) throw error
      await forgetAssets([asset.id])
    }
  })().finally(() => { pendingUploads.delete(asset.id) })
  pendingUploads.set(asset.id, task)
  return task
}

export async function syncAssetFiles(runId?: string) {
  if (runId && !(await fetch(assetStorageEndpoint, { method: 'HEAD' })).ok) return 0
  const { assets } = await readLibrary()
  let failures = 0
  for (const asset of assets) {
    if (asset.storage === 'r2' || (runId && !asset.id.startsWith(`run:${runId}:`))) continue
    try { await copyAssetFile(asset) }
    catch { failures++ }
  }
  return failures
}

export async function importAssets(files: File[], collectionId?: string, collection?: AssetCollection) {
  const collectionIds = collectionId ? [collectionId] : []
  const accepted = files.filter((file) => assetFileType(file.name, file.type))
  if (!accepted.length) throw new Error('Choose a supported image, video, audio, or 3D file.')
  const assets: Asset[] = []
  const failures: string[] = []
  for (const file of accepted) {
    try { assets.push(cloudAsset(await uploadAssetFile(file), undefined, collectionIds)) }
    catch (error) { failures.push(error instanceof Error ? error.message : 'An R2 upload failed.') }
  }
  if (!assets.length) throw new Error(failures[0])
  await write(['assets', 'collections'], (transaction) => {
    const store = transaction.objectStore('assets')
    for (const asset of assets) store.put(asset)
    if (collection) transaction.objectStore('collections').add(collection)
  })
  return { assets, failures, skipped: files.length - accepted.length }
}

export async function saveEntity(entity: AssetEntity) {
  await write(['entities', 'assets'], (transaction) => {
    const entities = transaction.objectStore('entities')
    const assets = transaction.objectStore('assets')
    if (!entity.referenceIds.length) { entities.put(entity); return }
    const referenceIds = new Set(entity.referenceIds)
    let pending = referenceIds.size
    for (const id of referenceIds) {
      const request = assets.get(id)
      request.onsuccess = () => {
        if (request.result && !isActiveAsset(request.result)) referenceIds.delete(id)
        if (--pending === 0) entities.put({ ...entity, referenceIds: [...referenceIds] })
      }
    }
  })
}

async function forgetAssets(ids: string[]) {
  if (!ids.length) return
  const deleted = new Set(ids)
  await write(['assets', 'entities'], (transaction) => {
    const assets = transaction.objectStore('assets')
    for (const id of deleted) assets.put({ id, deleted: true } satisfies AssetRecord)
    const cursor = transaction.objectStore('entities').openCursor()
    cursor.onsuccess = () => {
      const entry = cursor.result
      if (!entry) return
      const entity = entry.value as AssetEntity
      const referenceIds = entity.referenceIds.filter((id) => !deleted.has(id))
      if (referenceIds.length !== entity.referenceIds.length) entry.update({ ...entity, referenceIds })
      entry.continue()
    }
  })
}

export async function removeAsset(id: string) {
  await deleteAssetFile(id)
  await forgetAssets([id])
}

export async function removeEntity(id: string) {
  await write(['entities'], (transaction) => { transaction.objectStore('entities').delete(id) })
}

export async function saveCollection(collection: AssetCollection) {
  await write(['collections'], (transaction) => { transaction.objectStore('collections').put(collection) })
}

export async function removeCollection(id: string) {
  await write(['collections', 'assets'], (transaction) => {
    transaction.objectStore('collections').delete(id)
    const cursor = transaction.objectStore('assets').openCursor()
    cursor.onsuccess = () => {
      const entry = cursor.result
      if (!entry) return
      const asset = entry.value as AssetRecord
      if (isActiveAsset(asset) && asset.collectionIds.includes(id)) entry.update({ ...asset, collectionIds: asset.collectionIds.filter((item) => item !== id) })
      entry.continue()
    }
  })
}

export async function updateAsset(id: string, update: (asset: Asset) => Asset) {
  await write(['assets'], (transaction) => {
    const store = transaction.objectStore('assets')
    const request = store.get(id)
    request.onsuccess = () => { if (request.result && isActiveAsset(request.result)) store.put(update(request.result)) }
  })
}
