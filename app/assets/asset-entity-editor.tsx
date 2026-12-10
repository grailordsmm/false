'use client'

import * as Dialog from '@radix-ui/react-dialog'
import { StudioIcon } from '@/components/studio/studio-icons'
import { useId, useState, type FormEvent } from 'react'
import { StudioSelect } from '@/components/studio/studio-select'
import { assetEntityTypes, isAssetEntityType, type AssetEntity, type AssetEntityType } from '@/lib/asset-entities'
import type { Asset } from '@/lib/asset-library'
import { AssetThumbnail } from './asset-media'

export function EntityEditor({ entity, defaultType, images, uploadDisabled, onSave, onRemove }: {
  entity?: AssetEntity
  defaultType?: AssetEntityType
  images: Asset[]
  uploadDisabled: boolean
  onSave: (entity: AssetEntity, files: File[]) => Promise<void>
  onRemove?: () => Promise<void>
}) {
  const typeId = useId()
  const [type, setType] = useState(entity?.type ?? defaultType ?? 'characters')
  const [referenceIds, setReferences] = useState(entity?.referenceIds ?? [])
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmRemove, setConfirmRemove] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    const name = String(data.get('name') ?? '').trim()
    if (!name) { setError('Enter a name.'); return }
    setBusy(true)
    setError('')
    try {
      await onSave({ id: entity?.id ?? crypto.randomUUID(), name, type, description: String(data.get('description') ?? '').trim(), referenceIds }, files)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save the entity.')
    } finally {
      setBusy(false)
    }
  }

  return <form className="assets-dialog-form" onSubmit={submit}>
    {!defaultType && !entity && <label htmlFor={typeId}>Entity type
      <StudioSelect id={typeId} value={type} onChange={(value) => { if (isAssetEntityType(value)) setType(value) }}
        className="fc-select-field" options={Object.entries(assetEntityTypes).map(([value, { title }]) => ({ value, label: title }))} />
    </label>}
    <label>Name<input name="name" required maxLength={100} defaultValue={entity?.name} autoFocus /></label>
    <label>Description (optional)<textarea name="description" maxLength={500} defaultValue={entity?.description} /></label>
    <fieldset className="assets-entity-references">
      <legend>Reference images<span>{referenceIds.length + files.length} selected</span></legend>
      {images.length > 0 && <div className="assets-reference-picker">{images.map((image) => <label key={image.id} className="assets-reference-option" title={image.name}>
        <AssetThumbnail asset={image} /><span>{image.name}</span><input type="checkbox" checked={referenceIds.includes(image.id)} onChange={({ target }) => {
          setReferences((ids) => target.checked ? [...ids, image.id] : ids.filter((id) => id !== image.id))
        }} />
      </label>)}</div>}
      <label className="assets-control assets-reference-upload"><StudioIcon name="frame" size={15} /> Upload reference images
        <input type="file" accept="image/*" multiple aria-label="Upload reference images" disabled={uploadDisabled || busy} onChange={({ target }) => {
          setFiles(Array.from(target.files ?? []))
        }} />
      </label>
      {files.length > 0 && <span className="assets-reference-filenames">{files.map((file) => file.name).join(', ')}</span>}
    </fieldset>
    {error && <p role="alert">{error}</p>}
    {confirmRemove && <p>Delete {entity?.name}? Its reference images will stay in the library.</p>}
    <div className="assets-dialog-actions">
      {onRemove && <button type="button" className="assets-control assets-delete-entity" disabled={busy} onClick={async () => {
        if (!confirmRemove) { setConfirmRemove(true); return }
        setBusy(true)
        try { await onRemove() }
        catch { setError('Could not delete the entity.') }
        finally { setBusy(false) }
      }}>{confirmRemove ? 'Confirm delete' : 'Delete entity'}</button>}
      <Dialog.Close className="assets-control" disabled={busy}>Cancel</Dialog.Close>
      <button type="submit" className="assets-primary" disabled={busy || (uploadDisabled && files.length > 0)}>{busy ? 'Working…' : entity ? 'Save' : 'Create'}</button>
    </div>
  </form>
}
