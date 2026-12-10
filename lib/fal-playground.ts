import { getFalInputSchema, isAllowedFalEndpoint, orderedFields, type Model, type ModelDetail, type OpenApi } from './fal-catalog'
import { decodeFalPage, falPageObject, readFalPageHeader, readFalPageObject, readFalPageTexts } from './fal-public-page'

function readModes(value: unknown): Model[] | undefined {
  if (!Array.isArray(value)) return
  return value.flatMap((entry) => {
    const item = falPageObject(entry)
    const id = item?.id
    if (typeof id !== 'string' || id.length > 200 || !/^[\w.-]+(?:\/[\w.-]+)+$/.test(id) ||
        id.split('/').some((segment) => segment === '.' || segment === '..') ||
        !isAllowedFalEndpoint(id) || item?.deprecated || item?.removed) return []

    const group = falPageObject(item?.group)
    return [{
      id,
      name: typeof item?.title === 'string' ? item.title : id,
      description: typeof item?.shortDescription === 'string' ? item.shortDescription : '',
      category: typeof item?.category === 'string' ? item.category : '',
      group: typeof group?.key === 'string' && typeof group.label === 'string' ? { key: group.key, label: group.label } : undefined,
    }]
  })
}

function exampleValue(value: unknown, texts: ReadonlyMap<string, string>): unknown {
  if (typeof value === 'string' && value.startsWith('$')) return value.startsWith('$$') ? value.slice(1) : texts.get(value.slice(1))
  if (Array.isArray(value)) return value.map((entry) => exampleValue(entry, texts)).filter((entry) => entry !== undefined)
  const record = falPageObject(value)
  if (record) {
    return Object.fromEntries(Object.entries(record).flatMap(([key, entry]) => {
      const resolved = exampleValue(entry, texts)
      return resolved === undefined ? [] : [[key, resolved]]
    }))
  }
  return value
}

function playgroundInputSchema(modelData: Record<string, unknown>) {
  const app = falPageObject(modelData.appData)
  const openApi = falPageObject(falPageObject(app?.metadata)?.openapi) as OpenApi | undefined
  const path = falPageObject(modelData.functionMetadata)?.path
  if (typeof path !== 'string' || !Object.hasOwn(openApi?.paths ?? {}, path || '/')) return
  const operation = openApi?.paths?.[path || '/']
  if (operation) return getFalInputSchema({ paths: { [path || '/']: operation }, components: openApi?.components })
}

export function withFalPlayground(detail: ModelDetail, html: string): ModelDetail {
  const data = decodeFalPage(html)
  const modelData = falPageObject(readFalPageHeader(data, detail.model.id)?.modelData)
  if (modelData?.endpointId !== detail.model.id) return detail

  const variants = readModes(modelData.modes)
  if (variants?.some(({ id }) => id === detail.model.id)) detail = { ...detail, variants }

  const schema = (detail.transport === 'webrtc' ? undefined : playgroundInputSchema(modelData)) ?? detail.inputs
  if (!schema?.properties) return detail
  detail = { ...detail, inputs: schema }
  const texts = readFalPageTexts(data)
  const form = falPageObject(falPageObject(modelData.inputTypeMetadata)?.properties)
  if (form) {
    const fields = schema.properties
    const order = [...new Set([...Object.keys(form), ...orderedFields(schema)])].filter((name) =>
      Object.hasOwn(fields, name))
    const properties = Object.fromEntries(order.map((name) => {
      const field = fields[name]
      const property = falPageObject(form[name])
      if (!property) return [name, field]
      const ui = falPageObject(property.ui)
      const defaultValue = exampleValue(property.defaultValue, texts)
      return [name, {
        ...field,
        title: typeof property.label === 'string' && property.label.trim() ? property.label : field.title,
        description: field.description ?? (typeof property.description === 'string' ? property.description : undefined),
        default: defaultValue === undefined ? field.default : defaultValue,
        'x-fal-ui': {
          ...field['x-fal-ui'],
          frozen: ui?.frozen === true || field['x-fal-ui']?.frozen,
          hidden: ui?.hidden === true || field['x-fal-ui']?.hidden,
        },
      }]
    }))
    const primaryFields = order.filter((name) => {
      const property = falPageObject(form[name])
      return schema.required?.includes(name) || property?.required === true ||
        falPageObject(property?.ui)?.important === true
    })
    detail = { ...detail, inputs: { ...schema, properties, 'x-fal-order-properties': order }, primaryFields }
  }

  const playground = readFalPageObject(data, data.indexOf('{"initialInput":'))
  const initialInput = falPageObject(exampleValue(playground?.initialInput, texts))
  if (!initialInput) return detail

  const values = Object.fromEntries(Object.entries(initialInput).filter(([name]) => {
    const field = schema.properties?.[name]
    return Object.hasOwn(schema.properties ?? {}, name) && !field?.['x-fal-ui']?.hidden
  }))
  const output = exampleValue(falPageObject(playground?.requestData)?.json_output, texts)
  if (!Object.keys(values).length && output == null) return detail

  return { ...detail, playgroundExample: { values, output } }
}
