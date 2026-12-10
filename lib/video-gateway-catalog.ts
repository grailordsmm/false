import type { Schema } from './fal-catalog'
import { getInferenceKey } from './provider-key-store'
import { videoGateways, type GatewayMedia, type GatewayOption, type VideoGateway } from './video-gateway'

type Mode = 'text-to-video' | 'image-to-video' | 'reference-to-video' | 'edit-video' | 'extend-video'
type ReferenceLimits = Partial<Record<GatewayMedia['kind'], number>>
type Mapping = [openRouter: string, vercel: string, openRouterReferences?: ReferenceLimits]

// IDs are mapped explicitly so similarly named versions never replace each other.
const seedanceReferences = { image: 9, video: 3, audio: 3 }
const mappings: Record<string, Mapping> = {
  'alibaba/happy-wan': ['alibaba/happywan', 'alibaba/happywan', { image: 50, video: 10, audio: 10 }],
  'alibaba/happy-wan/prime': ['alibaba/happywan-prime', 'alibaba/happywan-prime', { image: 50, video: 10, audio: 10 }],
  'alibaba/wan-3.0': ['alibaba/wan-3.0', 'alibaba/wan-v3.0-video', { image: 10, video: 5, audio: 1 }],
  'alibaba/wan-3.0-prime': ['alibaba/wan-3.0-prime', 'alibaba/wan-v3.0-video-prime', { image: 10, video: 5, audio: 1 }],
  'bytedance/seedance-2.0/us': ['bytedance/seedance-2.0', 'bytedance/seedance-2.0', seedanceReferences],
  'bytedance/seedance-2.0/fast': ['bytedance/seedance-2.0-fast', 'bytedance/seedance-2.0-fast', seedanceReferences],
  'bytedance/seedance-2.0/mini': ['bytedance/seedance-2.0-mini', 'bytedance/seedance-2.0-mini', seedanceReferences],
  'bytedance/seedance-2.5/us': ['bytedance/seedance-2.5', 'bytedance/seedance-2.5', { image: 30, video: 10, audio: 10 }],
  'bytedance/seedance-2.5/flash': ['bytedance/seedance-2.5-flash', 'bytedance/seedance-2.5-flash', { image: 10, video: 5, audio: 5 }],
  'xai/grok-imagine-video': ['x-ai/grok-imagine-video', 'spacexai/grok-imagine-video', { image: 5 }],
  'xai/grok-imagine-video/v1.5': ['x-ai/grok-imagine-video-1.5', 'spacexai/grok-imagine-video-1.5', { image: 7 }],
  'xai/grok-imagine-video/v1.5/lite': ['x-ai/grok-imagine-video-1.5-lite', 'spacexai/grok-imagine-video-1.5-lite'],
  'minimax/h3-max': ['minimax/hailuo-3-max', 'minimax/minimax-h3-max'],
  'blackforestlabs/flux-3': ['black-forest-labs/flux-3-video', 'bfl/flux-3-video'],
  'blackforestlabs/flux-3.1': ['black-forest-labs/flux-3-1-video', 'bfl/flux-3.1-video', { image: 8, video: 8, audio: 8 }],
}

type MediaLimit = { max_count?: number; max_file_size_mb?: number; supported_formats?: string[]; supported_sources?: string[] }
type Capabilities = {
  supported_resolutions?: string[]
  supported_aspect_ratios?: string[]
  generate_audio?: boolean | null
  seed?: boolean | null
}
type CatalogEntry = Capabilities & {
  id: string
  type?: string
  supported_durations?: number[]
  supported_frame_images?: string[]
  supported_tasks?: string[]
  input_modalities?: { type: string }[]
  output_modalities?: { type: string; supported_parameters?: Record<string, { values?: string[] }> }[]
  video_capabilities?: Capabilities & {
    supported_operations?: string[]
    supported_durations_seconds?: number[]
    input_limits?: Partial<Record<GatewayMedia['kind'], MediaLimit>> & { text?: { max_chars?: number }; max_total_inputs?: number }
  }
}

const catalogs = {
  openrouter: 'https://openrouter.ai/api/v1/videos/models',
  vercel: 'https://ai-gateway.vercel.sh/v1/models',
}
const cache: Partial<Record<VideoGateway, { expires: number; entries: Promise<CatalogEntry[]> }>> = {}

function catalog(gateway: VideoGateway) {
  const current = cache[gateway]
  if (current && Date.now() < current.expires) return current.entries
  const entries = fetch(catalogs[gateway], { cache: 'no-store', signal: AbortSignal.timeout(6000) }).then(async (response) => {
    if (!response.ok) throw new Error('Gateway catalog unavailable')
    const body = await response.json()
    if (!Array.isArray(body?.data)) throw new Error('Invalid gateway catalog')
    return body.data as CatalogEntry[]
  }).catch((error) => {
    if (cache[gateway]?.entries === entries) delete cache[gateway]
    throw error
  })
  cache[gateway] = { expires: Date.now() + 300_000, entries }
  return entries
}

const modes = new Set<string>(['text-to-video', 'image-to-video', 'reference-to-video', 'edit-video', 'extend-video'])
export function gatewayModel(endpoint: string) {
  const slash = endpoint.lastIndexOf('/')
  const family = endpoint.slice(0, slash)
  const mode = endpoint.slice(slash + 1)
  if (slash > 0 && Object.hasOwn(mappings, family) && modes.has(mode)) return { mapping: mappings[family], mode: mode as Mode }
}

function choices(properties: Record<string, Schema>, name: string, type: 'string' | 'integer', values?: (string | number)[]) {
  if (values?.length) properties[name] = { type, enum: [...new Set(values)] }
}

export const vercelResolutions = {
  '480p': 480, '540p': 540, '720p': 720, '768p': 768, '1080p': 1080, '2k': 1440, '4k': 2160,
}

export async function getGatewayOption(endpoint: string, gateway: VideoGateway) {
  const target = gatewayModel(endpoint)
  if (!target) return
  const { mode, mapping } = target
  const [orModel, vercelModel, references] = mapping
  const model = gateway === 'openrouter' ? orModel : vercelModel
  const entry = (await catalog(gateway)).find((item) => item.id === model && (gateway !== 'vercel' || item.type === 'video'))
  if (!entry) return
  const caps = gateway === 'vercel' ? entry.video_capabilities : entry
  if (!caps) return
  const isEdit = mode === 'edit-video' || mode === 'extend-video'
  const inputLimits = entry.video_capabilities?.input_limits
  const operations = entry.video_capabilities?.supported_operations ?? []
  const parameters = entry.output_modalities?.find(({ type }) => type === 'video')?.supported_parameters
  const frames = entry.supported_frame_images ?? []
  if (gateway === 'vercel') {
    if (!operations.includes(mode === 'edit-video' ? 'video-editing' : mode)) return
    if (isEdit && model !== 'spacexai/grok-imagine-video') return
  } else {
    if (mode === 'image-to-video' && !frames.includes('first_frame') && !frames.includes('last_frame')) return
    if (mode === 'reference-to-video' && !references) return
    if (isEdit && !entry.supported_tasks?.includes(mode === 'edit-video' ? 'edit' : 'extend')) return
    if (mode === 'text-to-video' && entry.input_modalities && !entry.input_modalities.some(({ type }) => type === 'text')) return
  }

  const properties: Record<string, Schema> = {
    prompt: { type: 'string', title: 'Prompt', maxLength: inputLimits?.text?.max_chars ?? 25000 },
  }
  const required = ['prompt']
  const media: Record<string, GatewayMedia> = {}
  function addMedia(name: string, title: string, kind: GatewayMedia['kind'], maxItems?: number) {
    const limit = inputLimits?.[kind]
    const canUpload = gateway === 'openrouter' ? kind === 'image' : limit?.supported_sources?.includes('base64')
    const uploadBytes = canUpload ? Math.floor((limit?.max_file_size_mb ?? 20) * 1024 * 1024) : undefined
    media[name] = { kind, formats: limit?.supported_formats, uploadBytes }
    const description = canUpload ? undefined : 'Use a public HTTPS URL.'
    properties[name] = maxItems == null ? { type: 'string', title, description } : { type: 'array', title, description, items: { type: 'string' }, maxItems }
  }
  const anyFrame = mode === 'image-to-video' && gateway === 'openrouter' && model.startsWith('alibaba/happywan') && frames.includes('last_frame')
  if (mode === 'image-to-video') {
    if (gateway === 'vercel' || frames.includes('first_frame')) {
      addMedia('start_image_url', 'Start frame', 'image')
      if (!anyFrame) required.push('start_image_url')
    }
    if (gateway === 'vercel' ? operations.includes('first-last-frame') : frames.includes('last_frame')) {
      addMedia('end_image_url', 'End frame', 'image')
      if (!properties.start_image_url && !anyFrame) required.push('end_image_url')
    }
  }
  if (mode === 'reference-to-video') {
    for (const kind of ['image', 'video', 'audio'] as const) {
      const limit = gateway === 'vercel' ? inputLimits?.[kind] && (inputLimits[kind]?.max_count ?? 1) :
        entry.input_modalities?.some(({ type }) => type === kind) ? references?.[kind] : undefined
      if (limit) addMedia(`reference_${kind}_urls`, `Reference ${kind === 'audio' ? 'audio' : `${kind}s`}`, kind, limit)
    }
    if (!Object.keys(media).length) return
  }
  if (isEdit) {
    addMedia('video_url', 'Source video', 'video')
    required.push('video_url')
  }

  if (!isEdit) {
    choices(properties, 'resolution', 'string', caps.supported_resolutions?.filter((value) =>
      gateway === 'openrouter' || Object.hasOwn(vercelResolutions, value.toLowerCase()) || /^\d+x\d+$/.test(value)))
    choices(properties, 'aspect_ratio', 'string', caps.supported_aspect_ratios)
    if (gateway === 'vercel' ? caps.generate_audio === true : Boolean(parameters?.generate_audio)) {
      properties.generate_audio = { type: 'boolean', title: 'Generate audio', default: caps.generate_audio ?? undefined }
    }
    if (caps.seed === true) properties.seed = { type: 'integer', minimum: 0, maximum: 2147483647 }
    if (gateway === 'openrouter') choices(properties, 'quality', 'string', parameters?.quality?.values)
  }
  if (!isEdit || (mode === 'extend-video' && gateway === 'openrouter' && model === 'x-ai/grok-imagine-video')) {
    const durations = isEdit ? entry.supported_durations?.filter((value) => value >= 2 && value <= 10) :
      (gateway === 'vercel' ? entry.video_capabilities?.supported_durations_seconds : entry.supported_durations)?.filter((value) => Number.isInteger(value) && value > 0)
    if (durations?.length) {
      const values = [...new Set(durations)].sort((a, b) => a - b)
      const minimum = values[0]
      const maximum = values[values.length - 1]
      properties.duration = minimum < maximum && values.length === maximum - minimum + 1
        ? { type: 'integer', minimum, maximum }
        : { type: 'integer', enum: values }
    }
  }
  const option: GatewayOption = {
    gateway, model, configured: Boolean(await getInferenceKey(gateway)), inputs: { type: 'object', properties, required }, media,
  }
  return { option, mode, anyFrame, maxTotalInputs: inputLimits?.max_total_inputs ?? (model === 'black-forest-labs/flux-3-1-video' ? 8 : undefined) }
}

export async function getGatewayOptions(endpoint: string) {
  const results = await Promise.allSettled(videoGateways.map((gateway) => getGatewayOption(endpoint, gateway)))
  return results.flatMap((result) => result.status === 'fulfilled' && result.value ? [result.value.option] : [])
}
