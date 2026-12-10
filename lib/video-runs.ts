import { createGateway } from '@ai-sdk/gateway'
import { experimental_getVideoStatus, experimental_startVideo, type StartVideoResult } from 'ai'
import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { appDataDirectory } from './app-data'
import { getInferenceKey } from './provider-key-store'
import { getGatewayOption, vercelResolutions } from './video-gateway-catalog'
import { addGatewayKey, gatewayLabels, maxVideoRequestBytes, type GatewayMedia, type GatewayStatus, type VideoGateway } from './video-gateway'

type VideoRequest = NonNullable<Awaited<ReturnType<typeof getGatewayOption>>>
type VideoInput = {
  prompt: string
  resolution?: string
  aspect_ratio?: `${number}:${number}` | 'adaptive'
  duration?: number
  generate_audio?: boolean
  seed?: number
  quality?: string
}
type VideoAsset = { kind: GatewayMedia['kind']; url: string }
type OpenRouterOperation = { id: string; poll: string }
type Output = { source: 'openrouter' | 'url' | 'file'; url?: string; contentType: string }
type StoredRun = { id: string; model: string; keyId: string; result?: GatewayStatus; outputs?: Output[] } & (
  { gateway: 'openrouter'; operation: OpenRouterOperation } | { gateway: 'vercel'; operation: StartVideoResult['operation'] }
)

export class VideoRunError extends Error {
  constructor(message: string, readonly status = 400) { super(message) }
}

const runId = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i
const openRouterVideoApi = 'https://openrouter.ai/api/v1/videos'
const openRouterOrigins = new Set(['https://openrouter.ai', 'https://eu.openrouter.ai', 'https://us.openrouter.ai'])
const videoType = /^video\/[\w.+-]+$/i

export async function readVideoRequest(request: Request): Promise<unknown> {
  const length = Number(request.headers.get('content-length'))
  if (length > maxVideoRequestBytes) throw new VideoRunError('The attachments exceed the 64 MB request limit.', 413)
  if (!request.body) throw new VideoRunError('Enter video inputs.')
  const reader = request.body.getReader()
  const chunks: Buffer[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxVideoRequestBytes) {
      void reader.cancel().catch(() => {})
      throw new VideoRunError('The attachments exceed the 64 MB request limit.', 413)
    }
    chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength))
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new VideoRunError('Enter valid video inputs.')
  }
}

function httpsUrl(value: string) {
  if (!URL.canParse(value)) return
  const url = new URL(value)
  if (url.protocol === 'https:' && !url.username && !url.password) return url
}

function assetUrl(value: unknown, field: GatewayMedia, title: string) {
  const url = typeof value === 'string' && value.length <= 8192 ? httpsUrl(value) : undefined
  if (url) return url.href
  if (field.uploadBytes && typeof value === 'string' && value.startsWith(`data:${field.kind}/`)) {
    const data = /^data:([\w.+-]+\/[\w.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value)
    if (data && data[2].length % 4 === 0) {
      if (Buffer.byteLength(data[2], 'base64') > field.uploadBytes) throw new VideoRunError(`${title} exceeds the gateway's file size limit.`)
      const format = data[1].split('/')[1].toLowerCase()
      const extension = ({ mpeg: 'mp3', 'x-wav': 'wav', 'x-ms-bmp': 'bmp' } as Record<string, string>)[format] ?? format
      if (!field.formats || field.formats.includes(extension) || (extension === 'jpeg' && field.formats.includes('jpg'))) return value
    }
  }
  throw new VideoRunError(`Use ${field.uploadBytes ? 'a supported file or ' : ''}a public HTTPS URL for ${title.toLowerCase()}.`)
}

function normalizeInput(value: unknown, target: VideoRequest) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new VideoRunError('Enter video inputs.')
  const fields = value as Record<string, unknown>
  const { properties = {}, required = [] } = target.option.inputs
  for (const name of Object.keys(fields)) {
    if (!Object.hasOwn(properties, name)) throw new VideoRunError('An input is unavailable for the selected gateway.')
  }
  const scalar: Record<string, unknown> = {}
  const assets: Record<string, VideoAsset[]> = {}
  for (const [name, field] of Object.entries(properties)) {
    const input = fields[name]
    const title = field.title ?? name.replaceAll('_', ' ')
    if (input == null || (typeof input === 'string' && !input.trim()) || (Array.isArray(input) && !input.length)) {
      if (required.includes(name)) throw new VideoRunError(`Add ${title.toLowerCase()} before generating.`)
      continue
    }
    const media = target.option.media[name]
    if (media) {
      const items = field.type === 'array' ? input : [input]
      if (!Array.isArray(items) || (field.maxItems != null && items.length > field.maxItems)) throw new VideoRunError(`Check the number of inputs for ${title.toLowerCase()}.`)
      assets[name] = items.map((item) => ({ kind: media.kind, url: assetUrl(item, media, title) }))
      continue
    }
    if ((field.enum && !field.enum.some((allowed) => allowed === input)) ||
      (field.type === 'string' && (typeof input !== 'string' || input.length > (field.maxLength ?? 256))) ||
      (field.type === 'integer' && (typeof input !== 'number' || !Number.isSafeInteger(input) || input < (field.minimum ?? -Infinity) || input > (field.maximum ?? Infinity))) ||
      (field.type === 'boolean' && typeof input !== 'boolean')) throw new VideoRunError(`Check the value for ${title.toLowerCase()}.`)
    scalar[name] = input
  }
  if (target.anyFrame && !assets.start_image_url && !assets.end_image_url) throw new VideoRunError('Add a start or end frame.')
  const refs = Object.entries(assets).flatMap(([name, items]) => name.startsWith('reference_') ? items : [])
  if (target.mode === 'reference-to-video' && !refs.length) throw new VideoRunError('Add at least one reference.')
  if (refs.length > (target.maxTotalInputs ?? Infinity)) throw new VideoRunError(`Add at most ${target.maxTotalInputs} references in total.`)
  const frames = (['first_frame', 'last_frame'] as const).flatMap((type, index) => {
    const asset = assets[index === 0 ? 'start_image_url' : 'end_image_url']?.[0]
    return asset ? [{ ...asset, type }] : []
  })
  return { input: scalar as VideoInput, refs, frames, sourceVideo: assets.video_url?.[0] }
}

function gatewayFailure(gateway: VideoGateway, status: number | undefined, action: 'submit' | 'check' | 'download') {
  const label = gatewayLabels[gateway]
  const message = status === 401 || status === 403 ? `Check your ${label} API key and video access.` :
    status === 402 ? `Check your ${label} billing balance.` : status === 429 ? `${label} is rate-limiting requests. Try again shortly.` :
      status === 400 || status === 422 ? `${label} rejected the inputs. Check the settings for this model.` :
        status === 404 || status === 410 ? `${label} could not find this ${action === 'submit' ? 'model' : 'video job or output'}.` :
          action === 'submit' ? `Could not confirm submission with ${label}. Check your gateway activity before trying again.` :
            `Could not ${action === 'check' ? 'check the run with' : 'download the result from'} ${label}.`
  return new VideoRunError(message, status && status >= 400 && status < 500 ? status : 502)
}

async function openRouterRequest(url: string, secret: string, action: 'submit' | 'check' | 'download', init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  headers.set('Authorization', `Bearer ${secret}`)
  let response: Response
  try {
    response = await fetch(url, { ...init, headers, cache: 'no-store', redirect: 'error', signal: init.signal ?? AbortSignal.timeout(45_000) })
  } catch {
    throw gatewayFailure('openrouter', undefined, action)
  }
  if (!response.ok && !(action === 'download' && response.status === 416)) {
    await response.body?.cancel()
    throw gatewayFailure('openrouter', response.status, action)
  }
  return response
}

function openRouterJobUrl(value: unknown, id: string, content = false) {
  const url = typeof value === 'string' ? httpsUrl(value) : undefined
  if (url && openRouterOrigins.has(url.origin) && url.pathname === `/api/v1/videos/${encodeURIComponent(id)}${content ? '/content' : ''}`) return url.href
}

function vercelModel(secret: string, id: string) {
  return createGateway({ apiKey: secret, fetch: (input, init) => fetch(input, { ...init, cache: 'no-store', redirect: 'error' }) }).video(id)
}

function vercelResolution(resolution?: string, aspect?: string): `${number}x${number}` | undefined {
  if (!resolution) return
  if (/^\d+x\d+$/.test(resolution)) return resolution as `${number}x${number}`
  const length = vercelResolutions[resolution.toLowerCase() as keyof typeof vercelResolutions]
  if (!length) return
  const [x, y] = (aspect && aspect !== 'adaptive' ? aspect : '16:9').split(':').map(Number)
  if (!x || !y) return
  const even = (value: number) => Math.round(value / 2) * 2
  return x >= y ? `${even(length * x / y)}x${length}` : `${length}x${even(length * y / x)}`
}

function openRouterAsset({ kind, url }: VideoAsset) {
  const type = `${kind}_url`
  return { type, [type]: { url } }
}

function vercelReference({ kind, url }: VideoAsset) {
  if (url.startsWith('data:')) return { data: url }
  const extension = new URL(url).pathname.split('.').at(-1)?.toLowerCase() ?? ''
  const mime = {
    image: { jpg: 'jpeg', jpeg: 'jpeg', png: 'png', webp: 'webp', gif: 'gif', avif: 'avif', bmp: 'bmp', tiff: 'tiff', heic: 'heic', heif: 'heif' },
    audio: { mp3: 'mpeg', wav: 'wav', m4a: 'mp4' },
    video: { mp4: 'mp4', mov: 'quicktime', webm: 'webm' },
  }[kind] as Record<string, string>
  return { data: url, mediaType: `${kind}/${mime[extension] ?? { image: 'jpeg', audio: 'mpeg', video: 'mp4' }[kind]}` }
}

function runDirectory() {
  return process.env.FALSE_VIDEO_RUN_DIR || appDataDirectory('video-runs')
}

async function writeAtomically(path: string, data: string | Uint8Array) {
  const temporary = `${path}-${randomUUID()}.tmp`
  try {
    await writeFile(temporary, data, { mode: 0o600, flag: 'wx' })
    await rename(temporary, path)
  } finally {
    await rm(temporary, { force: true })
  }
}

async function saveRun(run: StoredRun) {
  const directory = runDirectory()
  await mkdir(directory, { recursive: true, mode: 0o700 })
  await writeAtomically(join(directory, `${run.id}.json`), JSON.stringify(run))
}

async function loadRun(id: string): Promise<StoredRun> {
  if (!runId.test(id)) throw new VideoRunError('Video run not found.', 404)
  try {
    return JSON.parse(await readFile(join(runDirectory(), `${id}.json`), 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new VideoRunError('Video run not found.', 404)
    throw error
  }
}

export async function submitVideo(endpoint: string, gateway: VideoGateway, values: unknown) {
  const target = await getGatewayOption(endpoint, gateway)
  if (!target) throw new VideoRunError('This model and mode are unavailable on the selected gateway.')
  const key = await getInferenceKey(gateway)
  if (!key) throw new VideoRunError(`${addGatewayKey(gateway)} before running this model.`, 401)
  const { input, frames, refs, sourceVideo } = normalizeInput(values, target)
  const { model } = target.option
  const id = randomUUID()
  if (gateway === 'openrouter') {
    const body = {
      model, ...input,
      ...(sourceVideo && { task: target.mode === 'edit-video' ? 'edit' : 'extend' }),
      ...(frames.length > 0 && { frame_images: frames.map((frame) => ({ ...openRouterAsset(frame), frame_type: frame.type })) }),
      ...((sourceVideo || refs.length > 0) && { input_references: (sourceVideo ? [sourceVideo] : refs).map(openRouterAsset) }),
    }
    const response = await openRouterRequest(openRouterVideoApi, key.secret, 'submit', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
    const job = await response.json()
    const poll = typeof job?.id === 'string' && openRouterJobUrl(job.polling_url, job.id)
    if (!poll) throw gatewayFailure(gateway, undefined, 'submit')
    await saveRun({ id, model, keyId: key.id, gateway, operation: { id: job.id, poll } })
  } else {
    let started: StartVideoResult
    try {
      started = await experimental_startVideo({
        model: vercelModel(key.secret, model), prompt: input.prompt,
        resolution: vercelResolution(input.resolution, input.aspect_ratio), aspectRatio: input.aspect_ratio,
        duration: input.duration, generateAudio: input.generate_audio, seed: input.seed,
        frameImages: frames.length ? frames.map((frame) => ({ frameType: frame.type, image: frame.url })) : undefined,
        inputReferences: refs.length ? refs.map(vercelReference) : undefined,
        providerOptions: sourceVideo ? { xai: { videoUrl: sourceVideo.url, mode: target.mode } } : undefined,
        maxRetries: 0, abortSignal: AbortSignal.timeout(45_000),
      })
    } catch (error) {
      const status = error && typeof error === 'object' && 'statusCode' in error ? Number(error.statusCode) : undefined
      throw gatewayFailure(gateway, status, 'submit')
    }
    await saveRun({ id, model, keyId: key.id, gateway, operation: started.operation })
  }
  return { id }
}

async function keyFor(run: StoredRun) {
  const key = await getInferenceKey(run.gateway, run.keyId)
  if (!key) throw new VideoRunError(`The ${gatewayLabels[run.gateway]} key used to submit this run is unavailable.`, 401)
  return key.secret
}

function failed(gateway: VideoGateway, note: string): GatewayStatus {
  return { status: 'Failed', note: `${gatewayLabels[gateway]} ${note}` }
}

function videoFile(run: StoredRun, index: number) {
  return join(runDirectory(), `${run.id}-${index}.video`)
}

async function complete(run: StoredRun, outputs: Output[]) {
  if (!outputs.length) return persistResult(run, failed(run.gateway, 'did not return a playable video.'))
  const result: GatewayStatus = { status: 'Completed', data: { videos: outputs.map(({ source, url, contentType }, index) => ({
    url: source === 'url' ? url! : `/api/video-runs/${run.id}/content/${index}`, content_type: contentType,
  })) } }
  await saveRun({ ...run, result, outputs })
  return result
}

async function persistResult(run: StoredRun, result: GatewayStatus) {
  await saveRun({ ...run, result })
  return result
}

async function poll(id: string): Promise<GatewayStatus> {
  const run = await loadRun(id)
  if (run.result) return run.result
  const secret = await keyFor(run)
  if (run.gateway === 'openrouter') {
    const response = await openRouterRequest(run.operation.poll, secret, 'check', { signal: AbortSignal.timeout(15_000) })
    const job = await response.json()
    if (job?.status === 'pending') return { status: 'Queued' }
    if (job?.status === 'in_progress') return { status: 'Generating' }
    if (['failed', 'cancelled', 'expired'].includes(job?.status)) {
      const note = job.status === 'failed' ? 'reported a generation failure.' : `reported that this run ${job.status}.`
      return persistResult(run, failed(run.gateway, note))
    }
    if (job?.status !== 'completed') throw gatewayFailure(run.gateway, undefined, 'check')
    const urls: unknown[] = Array.isArray(job.unsigned_urls) ? job.unsigned_urls : []
    return complete(run, urls.flatMap((value): Output[] => {
      const url = openRouterJobUrl(value, run.operation.id, true)
      return url ? [{ source: 'openrouter', url, contentType: 'video/mp4' }] : []
    }))
  }
  const job = await experimental_getVideoStatus(vercelModel(secret, run.model), {
    operation: run.operation, abortSignal: AbortSignal.timeout(30_000), maxRetries: 0,
  }).catch((error) => {
    const status = error && typeof error === 'object' && 'statusCode' in error ? Number(error.statusCode) : undefined
    throw gatewayFailure('vercel', status, 'check')
  })
  if (job.status === 'pending') return { status: 'Generating' }
  if (job.status === 'error') return persistResult(run, failed(run.gateway, 'reported a generation failure.'))
  const outputs: Output[] = []
  for (const video of job.videos) {
    const contentType = video.mediaType && videoType.test(video.mediaType) ? video.mediaType : 'video/mp4'
    if (video.type === 'url') {
      if (httpsUrl(video.url)) outputs.push({ source: 'url', url: video.url, contentType })
    } else if (video.type !== 'uploaded') {
      const data = video.type === 'base64' ? Buffer.from(video.data, 'base64') : video.data
      if (!data.byteLength) continue
      await writeAtomically(videoFile(run, outputs.length), data)
      outputs.push({ source: 'file', contentType })
    }
  }
  return complete(run, outputs)
}

const pendingPolls = new Map<string, Promise<GatewayStatus>>()
export function getVideoStatus(id: string) {
  const pending = pendingPolls.get(id)
  if (pending) return pending
  const next = poll(id).finally(() => pendingPolls.delete(id))
  pendingPolls.set(id, next)
  return next
}

function contentHeaders(type: string) {
  return new Headers({ 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' })
}

async function fileContent(run: StoredRun, index: number, range: string | null, type: string) {
  const file = videoFile(run, index)
  const { size } = await stat(file)
  const headers = contentHeaders(type)
  headers.set('Accept-Ranges', 'bytes')
  let start = 0
  let end = size - 1
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range)
    if (match?.[1]) start = Number(match[1])
    else if (match?.[2]) start = Math.max(0, size - Number(match[2]))
    if (match?.[1] && match[2]) end = Math.min(end, Number(match[2]))
    if (!match || (!match[1] && !match[2]) || start > end) {
      headers.set('Content-Range', `bytes */${size}`)
      return new Response(null, { status: 416, headers })
    }
    headers.set('Content-Range', `bytes ${start}-${end}/${size}`)
  }
  headers.set('Content-Length', String(end - start + 1))
  const body = size ? Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream<Uint8Array> : null
  return new Response(body, { status: range ? 206 : 200, headers })
}

export async function getVideoContent(request: Request, id: string, index: number) {
  const run = await loadRun(id)
  const output = run.outputs?.[index]
  if (!output) throw new VideoRunError('Video output not found.', 404)
  const range = request.headers.get('range')
  if (output.source === 'file') return fileContent(run, index, range, output.contentType)
  if (run.gateway !== 'openrouter' || output.source !== 'openrouter' || !output.url) throw new VideoRunError('Video output not found.', 404)
  const url = openRouterJobUrl(output.url, run.operation.id, true)
  if (!url) throw new VideoRunError('Video output not found.', 404)
  const response = await openRouterRequest(url, await keyFor(run), 'download', { headers: range ? { Range: range } : {}, signal: request.signal })
  const type = response.headers.get('content-type')?.split(';')[0].trim() ?? ''
  if (response.ok && type && !videoType.test(type) && type !== 'application/octet-stream') {
    await response.body?.cancel()
    throw gatewayFailure('openrouter', undefined, 'download')
  }
  const headers = contentHeaders(videoType.test(type) ? type : output.contentType)
  for (const name of ['content-length', 'content-range', 'accept-ranges']) {
    const value = response.headers.get(name)
    if (value) headers.set(name, value)
  }
  return new Response(response.body, { status: response.status, headers })
}
