import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { randomUUID } from 'node:crypto'
import { access, mkdir, readdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { appDataDirectory } from './app-data'
import { assetFileType } from './asset-file'
import type { CloudAsset } from './asset-library'
import { readR2Connection, type R2Credentials } from './r2-settings'

const prefix = 'assets/'
const objectKey = /^assets\/([a-zA-Z0-9_-]{1,170})~([^/\\\x00-\x1f\x7f]{1,180})$/u
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const generationId = /^run:[a-zA-Z0-9_-]{1,100}:\d{1,4}$/

function connectR2({ accountId, bucket, accessKeyId, secretAccessKey }: R2Credentials) {
  const client = new S3Client({
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`, region: 'auto', forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey }, requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
  })
  return { client, bucket, deletions: join(/* turbopackIgnore: true */ appDataDirectory('asset-deletions'), accountId, bucket) }
}

export async function assetStorage() {
  const { credentials, settings } = await readR2Connection()
  if (!credentials && settings.source !== 'none') throw new Error('Complete the Cloudflare R2 credentials in Settings → Storage.')
  return credentials ? connectR2(credentials) : null
}

export async function verifyR2Connection(credentials: R2Credentials, signal: AbortSignal) {
  const { client, bucket } = connectR2(credentials)
  try {
    await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, MaxKeys: 1 }), { abortSignal: signal })
  } finally {
    client.destroy()
  }
}

type Storage = ReturnType<typeof connectR2>

function assetIdFromObjectId(objectId: string) {
  if (uuid.test(objectId)) return objectId
  if (!objectId.startsWith('run_')) return
  const id = Buffer.from(objectId.slice(4), 'base64url').toString('utf8')
  if (generationId.test(id) && assetObjectId(id) === objectId) return id
}

export function readCloudAsset(key: string, created = new Date()): CloudAsset | undefined {
  const match = objectKey.exec(key)
  if (!match) return
  const [, objectId, name] = match
  const id = assetIdFromObjectId(objectId)
  if (!id) return
  const source = objectId.startsWith('run_') ? 'generation' : 'upload'
  const format = assetFileType(name)
  if (format) return { id, name: source === 'generation' ? name.replace(/\.[^.]+$/, '') : name, filename: name, type: format[0], source, created: created.toISOString(), url: `/api/assets/storage?${new URLSearchParams({ key })}` }
}

export function assetObjectId(id: string) {
  if (uuid.test(id)) return id
  if (generationId.test(id)) return `run_${Buffer.from(id).toString('base64url')}`
}

export function assetObjectKey(name: string, id: string = randomUUID()) {
  const objectId = assetObjectId(id)
  if (objectId) return `${prefix}${objectId}~${name}`
}

async function* listAssetObjects({ client, bucket }: Storage, signal: AbortSignal, objectPrefix = prefix) {
  let token: string | undefined
  do {
    const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: objectPrefix, ContinuationToken: token }), { abortSignal: signal })
    yield* page.Contents ?? []
    token = page.IsTruncated ? page.NextContinuationToken : undefined
  } while (token)
}

export async function listCloudAssets(storage: Storage, signal: AbortSignal) {
  const assets: CloudAsset[] = []
  for await (const object of listAssetObjects(storage, signal)) {
    const asset = object.Key && readCloudAsset(object.Key, object.LastModified)
    if (asset) assets.push(asset)
  }
  return assets
}

export async function listDeletedAssetIds({ deletions }: Storage) {
  try {
    const files = await readdir(/* turbopackIgnore: true */ deletions)
    return files.flatMap((file) => {
      const id = file.endsWith('.deleted') && assetIdFromObjectId(file.slice(0, -8))
      return id ? [id] : []
    })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

const assetMutations = new Map<string, Promise<unknown>>()

function mutateAsset<T>(marker: string, action: () => Promise<T>) {
  const current = (assetMutations.get(marker) ?? Promise.resolve()).catch(() => {}).then(action)
  assetMutations.set(marker, current)
  return current.finally(() => { if (assetMutations.get(marker) === current) assetMutations.delete(marker) })
}

async function markerExists(path: string) {
  try { await access(path); return true }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

export function putCloudAsset({ client, bucket, deletions }: Storage, id: string, key: string, contentType: string, body: Uint8Array, signal: AbortSignal) {
  const marker = join(/* turbopackIgnore: true */ deletions, assetObjectId(id)!)
  return mutateAsset(marker, async () => {
    if (await markerExists(`${marker}.deleted`)) return 'deleted'
    if (await markerExists(`${marker}.pending`)) return 'pending'
    try {
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentLength: body.byteLength, ContentType: contentType, IfNoneMatch: '*' }), { abortSignal: signal })
    } catch (error) {
      if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode !== 412) throw error
    }
    return 'stored'
  })
}

export function deleteCloudAsset(storage: Storage, objectId: string, signal: AbortSignal) {
  const marker = join(/* turbopackIgnore: true */ storage.deletions, objectId)
  return mutateAsset(marker, async () => {
    if (await markerExists(`${marker}.deleted`)) return
    // Record the intent before deleting so an interrupted delete can be retried without restoring the file.
    await mkdir(/* turbopackIgnore: true */ storage.deletions, { recursive: true, mode: 0o700 })
    await writeFile(`${marker}.pending`, '', { mode: 0o600 })
    const keys: string[] = []
    for await (const { Key } of listAssetObjects(storage, signal, `${prefix}${objectId}~`)) {
      if (Key && readCloudAsset(Key)) keys.push(Key)
    }
    for (const key of keys) {
      await storage.client.send(new DeleteObjectCommand({ Bucket: storage.bucket, Key: key }), { abortSignal: signal })
    }
    await rename(`${marker}.pending`, `${marker}.deleted`)
  })
}

export function getCloudObject({ client, bucket }: Storage, key: string, range: string | null, signal: AbortSignal) {
  return client.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: range ?? undefined }), { abortSignal: signal })
}
