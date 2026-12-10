import { GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { assetStorage, readCloudAsset } from '@/lib/asset-r2'
import { localRequest } from '@/lib/provider-key-store'

function reply(body: { error: string } | { url: string }, status: number) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: Request) {
  if (!localRequest(request, true)) return reply({ error: 'Open false.ai on localhost to use library assets.' }, 403)
  const body = await request.json().catch(() => null)
  const key: unknown = body?.key
  if (typeof key !== 'string' || !readCloudAsset(key)) return reply({ error: 'Asset not found.' }, 404)
  try {
    const storage = await assetStorage()
    if (!storage) return reply({ error: 'Connect Cloudflare R2 in Settings → Storage to use this asset.' }, 503)
    const { client, bucket } = storage
    const object = { Bucket: bucket, Key: key }
    try {
      await client.send(new HeadObjectCommand(object), { abortSignal: AbortSignal.any([request.signal, AbortSignal.timeout(15000)]) })
      return reply({ url: await getSignedUrl(client, new GetObjectCommand(object), { expiresIn: 3600 }) }, 200)
    } finally {
      client.destroy()
    }
  } catch (error) {
    if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) {
      return reply({ error: 'The selected asset is no longer in the library.' }, 404)
    }
    return reply({ error: 'Could not read the selected asset from Cloudflare R2.' }, 503)
  }
}
