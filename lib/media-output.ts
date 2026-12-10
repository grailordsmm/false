import { assetFileType, type AssetType } from './asset-file'

type Output = { url: string; type: AssetType }

export function mediaFrom(data: unknown, hint = '', depth = 0): Output[] {
  if (depth > 5 || !data) return []
  if (typeof data === 'object') {
    if (Array.isArray(data)) return data.flatMap((value) => mediaFrom(value, hint, depth + 1))
    return Object.entries(data).flatMap(([name, value]) => {
      const type = 'content_type' in data ? String(data.content_type) : hint
      return mediaFrom(value, name === 'url' ? type : name, depth + 1)
    })
  }
  if (typeof data !== 'string' || !((/^https?:\/\//i.test(data) && URL.canParse(data)) || /^\/api\/video-runs\/[\da-f-]{36}\/content\/\d+$/i.test(data))) return []
  const path = data.split(/[?#]/)[0]
  if (/video/i.test(hint) || /\.(mp4|webm|mov|m4v)$/i.test(path)) return [{ url: data, type: 'video' }]
  if (/image|frame|mask/i.test(hint) || /\.(png|jpe?g|webp|gif|avif)$/i.test(path)) return [{ url: data, type: 'image' }]
  if (/audio/i.test(hint) || /\.(mp3|wav|m4a|ogg|flac)$/i.test(path)) return [{ url: data, type: 'audio' }]
  if (assetFileType(path)?.[0] === 'model') return [{ url: data, type: 'model' }]
  return []
}
