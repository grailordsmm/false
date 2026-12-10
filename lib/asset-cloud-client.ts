import { assetFileType, cloudFilename, maxAssetBytes } from './asset-file'
import type { Asset, CloudAsset } from './asset-library'

export const assetStorageEndpoint = '/api/assets/storage'

export function assetReferenceKey(url: string) {
  const prefix = assetStorageEndpoint + '?'
  if (!url.startsWith(prefix)) return undefined
  const params = new URLSearchParams(url.slice(prefix.length))
  const key = params.get('key')
  return params.size === 1 && key?.startsWith('assets/') ? key : undefined
}

export async function signAssetReference(key: string): Promise<string> {
  const response = await fetch('/api/assets/reference', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }),
  })
  const result = await response.json() as { url?: string; error?: string }
  if (!response.ok || !result.url) throw new Error(result.error ?? 'Could not open the selected asset.')
  return result.url
}

export class AssetDeletedError extends Error {}

export async function uploadAssetFile(file: File, id?: string) {
  const name = cloudFilename(file.name, file.type)
  if (!name || !assetFileType(file.name, file.type)) throw new Error('Choose a supported image, video, audio, or 3D file.')
  if (file.size > maxAssetBytes) throw new Error('Choose a file up to 100 MiB for R2 uploads.')
  const params = new URLSearchParams({ name })
  if (id) params.set('id', id)
  const response = await fetch(`${assetStorageEndpoint}?${params}`, { method: 'POST', body: file })
  if (response.status === 410) throw new AssetDeletedError('This asset was deleted.')
  const result = await response.json() as { asset?: CloudAsset; error?: string }
  if (!response.ok || !result.asset) throw new Error(result.error ?? 'Could not upload the file to R2.')
  return result.asset
}

export async function deleteAssetFile(id: string) {
  const response = await fetch(`${assetStorageEndpoint}?${new URLSearchParams({ id })}`, { method: 'DELETE' })
  if (response.ok) return
  const result = await response.json().catch(() => null) as { error?: string } | null
  throw new Error(result?.error ?? 'Could not delete the file from R2.')
}

export async function generatedAssetFile(asset: Extract<Asset, { source: 'generation' }>) {
  const url = new URL(asset.url, location.origin)
  const sameOrigin = url.origin === location.origin
  if (!sameOrigin && url.protocol !== 'https:') throw new Error('The generated file URL is unavailable.')
  const response = await fetch(url, { credentials: sameOrigin ? 'same-origin' : 'omit', signal: AbortSignal.timeout(60_000) })
  if (!response.ok) throw new Error('Could not read the generated file.')
  if (Number(response.headers.get('content-length')) > maxAssetBytes) throw new Error('The generated file exceeds the 100 MiB upload limit.')
  const declared = response.headers.get('content-type')?.split(';')[0].trim() ?? ''
  const pathFormat = assetFileType(url.pathname)
  const format = assetFileType('', declared) ?? ((!declared || declared === 'application/octet-stream' || declared.startsWith(`${asset.type}/`)) ? pathFormat : undefined)
  const filename = format && format[0] === asset.type && (asset.type === 'model'
    ? cloudFilename(`${asset.name}.${url.pathname.split('.').pop()}`, format[1])
    : cloudFilename(asset.name, format[1], true))
  if (!filename) throw new Error('The generator did not return a supported media file.')
  const blob = await response.blob()
  return new File([blob], filename, { type: format[1] })
}
