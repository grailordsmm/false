/* eslint-disable @next/next/no-img-element */
'use client'

import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { StudioIcon } from '@/components/studio/studio-icons'
import type { Asset } from '@/lib/asset-library'

export const mediaTypes = {
  image: { title: 'Image', icon: 'image', extension: 'png' },
  video: { title: 'Video', icon: 'video', extension: 'mp4' },
  audio: { title: 'Audio', icon: 'waveform', extension: 'mp3' },
  model: { title: '3D', icon: 'box', extension: 'glb' },
} as const

function useAssetUrl(asset: Asset) {
  const file = 'file' in asset ? asset.file : undefined
  const [local, setLocal] = useState<{ file: File; url: string }>()
  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    let active = true
    queueMicrotask(() => { if (active) setLocal({ file, url }) })
    return () => { active = false; URL.revokeObjectURL(url) }
  }, [file])
  return 'url' in asset ? asset.url : local?.file === file ? local?.url : undefined
}

function assetFilename(asset: Asset) {
  if ('filename' in asset && asset.filename) return asset.filename
  if (asset.source === 'upload') return asset.name
  const remoteExtension = /\.([a-z\d]{2,5})$/i.exec(asset.url.split(/[?#]/)[0])?.[1]
  return `${asset.name}.${remoteExtension ?? mediaTypes[asset.type].extension}`
}

export async function downloadImages(assets: Asset[]) {
  const { zipSync } = await import('fflate')
  const files = await Promise.allSettled(assets.map(async (asset) => {
    if ('file' in asset) return new Uint8Array(await asset.file.arrayBuffer())
    const response = await fetch(asset.url, { signal: AbortSignal.timeout(15_000) })
    if (!response.ok) throw new Error('Image unavailable')
    return new Uint8Array(await response.arrayBuffer())
  }))
  const entries = Object.fromEntries(files.flatMap((file, index) => file.status === 'fulfilled'
    ? [[`${index + 1}-${assetFilename(assets[index]).replace(/[^\p{L}\p{N} ._-]/gu, '_')}`, file.value]]
    : []))
  const count = Object.keys(entries).length
  if (!count) throw new Error('Could not download these images.')
  const archive = zipSync(entries, { level: 0 })
  const url = URL.createObjectURL(new Blob([archive], { type: 'application/zip' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'false-ai-images.zip'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
  return count
}

function AssetVisual({ asset, url, preview = false }: { asset: Asset; url?: string; preview?: boolean }) {
  const [failedUrl, setFailedUrl] = useState<string>()
  const { icon, title } = mediaTypes[asset.type]
  const label = `${title}: ${asset.name}`
  if (url && failedUrl !== url) {
    if (asset.type === 'image') return <img src={url} alt={preview ? asset.name : ''} loading={preview ? 'eager' : 'lazy'} onError={() => setFailedUrl(url)} />
    if (asset.type === 'video') return <video src={url} controls={preview} muted={!preview} playsInline preload="metadata" aria-label={label} onError={() => setFailedUrl(url)} />
    if (asset.type === 'audio' && preview) return <audio src={url} controls preload="metadata" aria-label={label} onError={() => setFailedUrl(url)} />
  }
  return <span className="assets-placeholder"><StudioIcon name={icon} size={24} />{preview && (failedUrl ? 'Preview unavailable' : title)}</span>
}

export function AssetCard({ asset, onOpen, onFavorite, onDelete }: { asset: Asset; onOpen: () => void; onFavorite: () => void; onDelete: () => void }) {
  const url = useAssetUrl(asset)
  const { icon } = mediaTypes[asset.type]
  return <article className="assets-media-card">
    <button type="button" className="assets-media-open" aria-label={`View ${asset.name}`} onClick={onOpen}>
      <span className="assets-thumbnail"><AssetVisual asset={asset} url={url} /></span>
      <span className="assets-media-title"><StudioIcon name={icon} size={13} /> <span title={asset.name}>{asset.name}</span></span>
    </button>
    <div className="assets-media-actions">
      <button type="button" className="assets-card-delete" aria-label={`Delete ${asset.name}`} title="Delete" onClick={onDelete}><Trash2 size={15} /></button>
      <button type="button" className="assets-favorite" aria-label={`Favorite ${asset.name}`} aria-pressed={asset.favorite} onClick={onFavorite}>
        <StudioIcon name="favorite" filled={asset.favorite} />
      </button>
    </div>
  </article>
}

export function AssetThumbnail({ asset }: { asset: Asset }) {
  const url = useAssetUrl(asset)
  return <span className="assets-thumbnail"><AssetVisual asset={asset} url={url} /></span>
}

export function AssetPreview({ asset }: { asset: Asset }) {
  const url = useAssetUrl(asset)
  return <>
    <div className="assets-detail-preview"><AssetVisual asset={asset} url={url} preview /></div>
    {url && <a className="assets-control" href={url} download={assetFilename(asset)} target="_blank" rel="noreferrer"><StudioIcon name="download" size={14} /> Download</a>}
  </>
}
