export function isAllowedFalEndpoint(id: string) {
  const namespace = id.split('/', 1)[0].toLowerCase()
  return namespace !== 'fal-ai'
}

export type Model = {
  id: string
  name: string
  description: string
  category: string
  date?: string
  kind?: string
  thumbnail?: string
  tags?: string[]
  license?: string
  group?: { key: string; label: string }
}

export type Schema = {
  $ref?: string
  type?: string
  title?: string
  description?: string
  default?: unknown
  example?: unknown
  examples?: unknown[]
  enum?: (string | number | boolean | null)[]
  format?: string
  properties?: Record<string, Schema>
  required?: string[]
  anyOf?: Schema[]
  oneOf?: Schema[]
  allOf?: Schema[]
  items?: Schema
  minimum?: number
  maximum?: number
  exclusiveMinimum?: number
  exclusiveMaximum?: number
  minItems?: number
  maxItems?: number
  minLength?: number
  maxLength?: number
  pattern?: string
  additionalProperties?: boolean | Schema
  'x-fal-order-properties'?: string[]
  'x-fal-ui'?: { order?: number; hidden?: boolean; frozen?: boolean }
}

export function orderedFields(schema: Schema) {
  const properties = schema.properties ?? {}
  return [...new Set([...(schema['x-fal-order-properties'] ?? []), ...Object.keys(properties)])]
    .filter((name) => Object.hasOwn(properties, name))
}

type JsonContent = { content?: Record<string, { schema?: Schema }> }
type Operation = { requestBody?: JsonContent }
export type OpenApi = {
  paths?: Record<string, { post?: Operation }>
  components?: { schemas?: Record<string, Schema> }
}

function resolveSchema(schema: Schema, schemas: Record<string, Schema> = {}, visited: string[] = []): Schema {
  const reference = schema.$ref?.split('/').at(-1)
  const target = reference && schemas[reference]
  if (target && reference && !visited.includes(reference)) {
    return resolveSchema({ ...target, ...schema, $ref: undefined }, schemas, [...visited, reference])
  }
  const combined = schema.allOf?.map((part) => resolveSchema(part, schemas, visited))
  if (combined?.length === 1) return { ...combined[0], ...schema, allOf: undefined }

  const variants = schema.anyOf ?? schema.oneOf
  const nonNull = variants?.filter((part) => part.type !== 'null')
  if (variants && nonNull?.length === 1) {
    const value = resolveSchema(nonNull[0], schemas, visited)
    return { ...value, ...schema, anyOf: undefined, oneOf: undefined }
  }
  return {
    ...schema,
    properties: schema.properties
      ? Object.fromEntries(Object.entries(schema.properties).map(([key, value]) => [key, resolveSchema(value, schemas, visited)]))
      : undefined,
    items: schema.items && resolveSchema(schema.items, schemas, visited),
  }
}

export function getFalInputSchema(document?: OpenApi) {
  const paths = document?.paths ?? {}
  for (const [path, { post }] of Object.entries(paths)) {
    const request = post?.requestBody?.content?.['application/json']
    if (!path.includes('{request_id}') && request?.schema) {
      return resolveSchema(request.schema, document?.components?.schemas)
    }
  }
}

type AsyncApi = {
  components?: {
    messages?: Record<string, { payload?: Schema }>
    schemas?: Record<string, Schema>
  }
}

export function getRealtimeInputs(document: AsyncApi) {
  const payload = document.components?.messages?.['client.configure']?.payload
  if (!payload) return
  const schema = resolveSchema(payload, document.components?.schemas)
  if (!schema.properties) return
  const fields = Object.entries(schema.properties)
    .filter(([, field]) => !field['x-fal-ui']?.hidden)
    .sort(([, a], [, b]) => (a['x-fal-ui']?.order ?? Infinity) - (b['x-fal-ui']?.order ?? Infinity))
  const properties = Object.fromEntries(fields)
  return {
    ...schema,
    properties,
    required: schema.required?.filter((name) => Object.hasOwn(properties, name)),
    'x-fal-order-properties': Object.keys(properties),
  }
}

export type CatalogPage = { models: Model[]; nextCursor: string | null; total: number }
export type ModelDetail = {
  model: Model
  inputs?: Schema
  playgroundExample?: { values: Record<string, unknown>; output?: unknown }
  variants?: Model[]
  primaryFields?: string[]
  transport?: 'webrtc'
}

export const falRealtimeContracts = new Map([
  ['minimax/h3-max/director', 'minimax-h3-max-director'],
  ['minimax/h3-max/reference-director', 'minimax-h3-max-reference-director'],
])

export type FalCatalogEntry = {
  endpoint_id: string
  metadata?: {
    display_name?: string
    status?: 'active' | 'deprecated'
    description?: string
    category?: string
    date?: string
    kind?: string
    thumbnail_url?: string
    highlighted?: boolean
    pinned?: boolean
    tags?: string[]
    license_type?: string
    group?: Model['group']
  }
  openapi?: OpenApi
}

export function isFalCatalogEntryAvailable(entry: FalCatalogEntry) {
  return entry.metadata?.status !== 'deprecated'
}

export function toFalModel(entry: FalCatalogEntry): Model {
  const metadata = entry.metadata
  return {
    id: entry.endpoint_id,
    name: metadata?.display_name || entry.endpoint_id,
    description: metadata?.description || '',
    category: metadata?.category || '',
    date: metadata?.date,
    kind: metadata?.kind,
    thumbnail: metadata?.thumbnail_url,
    tags: metadata?.tags,
    license: metadata?.license_type,
    group: metadata?.group,
  }
}

export function categoryName(value: string) {
  return value.replaceAll('-', ' ').replace(/^./, (letter) => letter.toUpperCase())
}
