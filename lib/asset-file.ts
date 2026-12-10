export type AssetType = 'image' | 'video' | 'audio' | 'model'
export const maxAssetBytes = 100 * 1024 * 1024

const extensions: Record<string, readonly [AssetType, string]> = {
  png: ['image', 'image/png'], jpg: ['image', 'image/jpeg'], jpeg: ['image', 'image/jpeg'], webp: ['image', 'image/webp'],
  gif: ['image', 'image/gif'], avif: ['image', 'image/avif'], bmp: ['image', 'image/bmp'], heic: ['image', 'image/heic'],
  tif: ['image', 'image/tiff'], tiff: ['image', 'image/tiff'],
  mp4: ['video', 'video/mp4'], webm: ['video', 'video/webm'], mov: ['video', 'video/quicktime'], m4v: ['video', 'video/mp4'],
  avi: ['video', 'video/x-msvideo'], mkv: ['video', 'video/x-matroska'],
  mp3: ['audio', 'audio/mpeg'], wav: ['audio', 'audio/wav'], m4a: ['audio', 'audio/mp4'], ogg: ['audio', 'audio/ogg'],
  flac: ['audio', 'audio/flac'], aac: ['audio', 'audio/aac'],
  glb: ['model', 'model/gltf-binary'], gltf: ['model', 'model/gltf+json'], obj: ['model', 'application/octet-stream'],
  stl: ['model', 'application/octet-stream'], fbx: ['model', 'application/octet-stream'], ply: ['model', 'application/octet-stream'],
  usdz: ['model', 'application/octet-stream'],
}

export function assetFileType(name: string, mime = ''): readonly [AssetType, string] | undefined {
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase()
  if (extension === 'svg' || extension === 'svgz' || mime === 'image/svg+xml') return
  if (extension && Object.hasOwn(extensions, extension)) return extensions[extension]
  return Object.values(extensions).find(([type, candidate]) => type !== 'model' && candidate === mime)
}

export function cloudFilename(name: string, mime: string, addExtension = false) {
  const safeName = name.trim().replace(/[\u0000-\u001f\u007f/\\]/gu, '_').slice(0, 180)
  if (!addExtension && assetFileType(safeName)) return safeName
  const format = Object.entries(extensions).find(([, [type, candidate]]) => type !== 'model' && candidate === mime)
  return format ? `${(safeName || 'Asset').slice(0, 175)}.${format[0]}` : undefined
}
