import { Buffer } from 'node:buffer'
import { assetFileType, maxAssetBytes } from '@/lib/asset-file'
import { assetObjectId, assetObjectKey, assetStorage, deleteCloudAsset, getCloudObject, listCloudAssets, listDeletedAssetIds, putCloudAsset, readCloudAsset } from '@/lib/asset-r2'
import { localRequest } from '@/lib/provider-key-store'

const tooLarge = 'Choose a file up to 100 MiB for R2 uploads.'

function errorResponse(message: string, status: number) {
  return Response.json({ error: message }, { status })
}

function connectionError(error: unknown) {
  const message = error instanceof Error && error.message.startsWith('Complete the Cloudflare R2 credentials')
    ? error.message : 'Could not access the R2 bucket. Check the bucket and the R2 key’s Object Read & Write permission.'
  return errorResponse(message, 503)
}

export async function HEAD(request: Request) {
  if (!localRequest(request)) return new Response(null, { status: 403 })
  try {
    return new Response(null, { status: await assetStorage() ? 204 : 503 })
  } catch {
    return new Response(null, { status: 503 })
  }
}

export async function GET(request: Request) {
  if (!localRequest(request)) return errorResponse('Open false.ai on localhost to access this library.', 403)
  const key = new URL(request.url).searchParams.get('key')
  try {
    const storage = await assetStorage()
    if (!key) {
      if (!storage) return Response.json({ mode: 'local', assets: [] })
      const assets = await listCloudAssets(storage, AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]))
      const deletedIds = await listDeletedAssetIds(storage)
      return Response.json({ mode: 'r2', assets, deletedIds })
    }
    if (!storage) return errorResponse('Cloudflare R2 credentials are required to open this file.', 503)
    const asset = readCloudAsset(key)
    const format = asset && assetFileType(asset.filename)
    if (!format) return errorResponse('Asset not found.', 404)
    const range = request.headers.get('range')
    if (range && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) return errorResponse('Unsupported byte range.', 416)
    const object = await getCloudObject(storage, key, range, request.signal)
    if (!object.Body) return errorResponse('Asset not found.', 404)
    const headers = new Headers({ 'Content-Type': format[1], 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store', 'Accept-Ranges': 'bytes' })
    if (object.ContentLength !== undefined) headers.set('Content-Length', String(object.ContentLength))
    if (object.ContentRange) headers.set('Content-Range', object.ContentRange)
    return new Response(object.Body.transformToWebStream(), { status: object.ContentRange ? 206 : 200, headers })
  } catch (error) {
    const code = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode
    if (key && code === 404) return errorResponse('Asset not found.', 404)
    if (key && code === 416) return errorResponse('Unsupported byte range.', 416)
    return connectionError(error)
  }
}

export async function POST(request: Request) {
  if (!localRequest(request, true)) return errorResponse('Open false.ai on localhost to upload media.', 403)
  const params = new URL(request.url).searchParams
  const name = params.get('name')?.trim()
  const type = name && assetFileType(name)
  if (!name || name.length > 180 || /[\/\\\x00-\x1f\x7f]/.test(name) || !type || request.headers.get('content-type') === 'image/svg+xml') {
    return errorResponse('Choose a supported media file with a valid filename.', 400)
  }
  const key = assetObjectKey(name, params.get('id') ?? undefined)
  const asset = key && readCloudAsset(key)
  if (!key || !asset) return errorResponse('Invalid asset ID.', 400)
  if (Number(request.headers.get('content-length')) > maxAssetBytes) return errorResponse(tooLarge, 413)
  try {
    const storage = await assetStorage()
    if (!storage) return errorResponse('Add Cloudflare R2 credentials in Settings → Storage before uploading.', 503)
    const reader = request.body?.getReader()
    if (!reader) return errorResponse('Choose a file with content.', 400)
    const chunks: Uint8Array[] = []
    let size = 0
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      size += chunk.value.byteLength
      if (size > maxAssetBytes) { await reader.cancel(); return errorResponse(tooLarge, 413) }
      chunks.push(chunk.value)
    }
    if (!size) return errorResponse('Choose a file with content.', 400)
    const result = await putCloudAsset(storage, asset.id, key, type[1], Buffer.concat(chunks, size), AbortSignal.timeout(60_000))
    if (result === 'deleted') return errorResponse('This asset was deleted.', 410)
    if (result === 'pending') return errorResponse('Deletion is pending for this asset.', 409)
    return Response.json({ asset }, { status: 201 })
  } catch (error) {
    return connectionError(error)
  }
}

export async function DELETE(request: Request) {
  if (!localRequest(request, true)) return errorResponse('Open false.ai on localhost to delete media.', 403)
  const id = new URL(request.url).searchParams.get('id')
  const objectId = id && assetObjectId(id)
  if (!objectId) return errorResponse('Invalid asset ID.', 400)
  try {
    const storage = await assetStorage()
    if (!storage) return errorResponse('Connect Cloudflare R2 before deleting media.', 503)
    await deleteCloudAsset(storage, objectId, AbortSignal.timeout(60_000))
    return new Response(null, { status: 204 })
  } catch (error) {
    return connectionError(error)
  }
}
