import { assetReferenceKey } from '@/lib/asset-cloud-client'
import type { Asset, Library } from '@/lib/asset-library'
import { assetEntityTypes } from '@/lib/asset-entities'
import type { GatewayMedia } from '@/lib/video-gateway'

export const fileExtensions = {
  image: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic', 'heif'],
  video: ['mp4', 'mov', 'webm', 'm4v', 'gif'],
  audio: ['mp3', 'ogg', 'wav', 'm4a', 'aac'],
}

export function mediaKind(name: string) {
  if (name.includes('video')) return 'video'
  if (name.includes('audio')) return 'audio'
  if (name.includes('file') || name.includes('media')) return ''
  return 'image'
}

export function inputMedia(value: unknown, files: File[], multiple: boolean) {
  if (!multiple && files.length) return files.slice(0, 1)
  const urls = (Array.isArray(value) ? value : [value]).flatMap((item) => {
    if (typeof item !== 'string') return []
    const url = item.trim()
    return assetReferenceKey(url) || (/^https?:\/\//i.test(url) && URL.canParse(url)) ? [url] : []
  })
  return multiple ? [...urls, ...files] : urls.slice(0, 1)
}

export function inputFilename(url: string) {
  const key = assetReferenceKey(url)
  const filename = key ? key.slice(key.indexOf('~') + 1) : url.split(/[?#]/, 1)[0].split('/').pop()
  try { return decodeURIComponent(filename ?? '') }
  catch { return filename ?? '' }
}

export function assetInput(asset: Asset, kind: ReturnType<typeof mediaKind>, gateway?: GatewayMedia) {
  if (kind && asset.type !== kind) return undefined
  if ('file' in asset) {
    const { file } = asset
    if (gateway && (gateway.uploadBytes == null || file.size > gateway.uploadBytes)) return undefined
    const extension = file.name.split('.').at(-1)?.toLowerCase() ?? ''
    return !kind || (gateway?.formats ?? fileExtensions[kind]).includes(extension) ? file : undefined
  }
  const name = asset.filename ?? inputFilename(asset.url)
  const extension = name.split('.').at(-1)?.toLowerCase() ?? ''
  if (gateway?.formats && name.includes('.') && !gateway.formats.includes(extension)) return undefined
  const isWebUrl = (gateway ? /^https:\/\//i : /^https?:\/\//i).test(asset.url) && URL.canParse(asset.url)
  return assetReferenceKey(asset.url) || isWebUrl ? asset.url : undefined
}

export function referenceLabel(kind: Exclude<ReturnType<typeof mediaKind>, ''>, index: number) {
  return kind[0].toUpperCase() + kind.slice(1) + ' ' + (index + 1)
}

export function sameInput(a: File | string, b: File | string) {
  return a === b || (typeof a !== 'string' && typeof b !== 'string' &&
    a.name === b.name && a.size === b.size && a.lastModified === b.lastModified)
}

export function entityReferences(library: Library, current: (File | string)[], limit: number, gateway?: GatewayMedia) {
  const assets = new Map(library.assets.map((asset) => [asset.id, asset]))
  return library.entities.map((entity) => {
    const inputs = entity.referenceIds.flatMap((id) => {
      const asset = assets.get(id)
      const input = asset && assetInput(asset, 'image', gateway)
      return input === undefined ? [] : [input]
    })
    const additions = inputs.filter((value, index) =>
      !current.some((item) => sameInput(value, item)) && inputs.findIndex((item) => sameInput(value, item)) === index)
    const newLinks = additions.filter((item) => typeof item === 'string')
    const next = [...current.filter((item) => typeof item === 'string'), ...newLinks,
      ...current.filter((item) => typeof item !== 'string'), ...additions.filter((item) => typeof item !== 'string')]
    const status = !entity.referenceIds.length ? 'Add reference images in Assets' :
      inputs.length !== entity.referenceIds.length ? 'Some reference images are unavailable for this provider' :
        next.length > limit ? `This field allows up to ${limit} images` : undefined
    const labels = inputs.map((input) => referenceLabel('image', next.findIndex((item) => sameInput(input, item))))
    const type = assetEntityTypes[entity.type].singular
    return {
      id: entity.id,
      label: entity.name,
      detail: status ?? `${type[0].toUpperCase() + type.slice(1)} · ${labels.length} ${labels.length === 1 ? 'image' : 'images'}`,
      disabled: Boolean(status),
      insert: labels.length === 1 ? labels[0] : `(${labels.join(', ')})`,
      links: next.filter((item) => typeof item === 'string'),
      files: next.filter((item) => typeof item !== 'string'),
      renumber: current.map((input, index) => index + 1 + (typeof input === 'string' ? 0 : newLinks.length)),
    }
  })
}
