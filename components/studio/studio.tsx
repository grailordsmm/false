'use client'

import { type CSSProperties, type FormEvent, useCallback, useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { History, LoaderCircle } from 'lucide-react'
import { assetReferenceKey } from '@/lib/asset-cloud-client'
import { isAllowedFalEndpoint, orderedFields, type Model, type ModelDetail, type Schema } from '@/lib/fal-catalog'
import { addGatewayKey, gatewayLabels, maxVideoRequestBytes, type GatewayOption, type VideoGateway } from '@/lib/video-gateway'
import { readApi } from './catalog'
import { StudioIcon } from './studio-icons'
import { StudioSelect } from './studio-select'
import { LivePreview, useLiveSession } from './live-session'
import { fieldName, getValues, isMedia, MediaField, ModelField, uploadInputFiles, type Files, type Values } from './model-fields'
import { inputFilename, inputMedia, mediaKind, referenceLabel } from './prompt-references'
import type { PromptReferences } from './prompt-input'
import { ModelBreadcrumb } from './model-breadcrumb'
import { ModelPicker } from './model-picker'
import { ModelPricing } from './model-pricing'
import { Preview } from './preview'
import { StudioHeader } from './reference'
import { errorMessage, fal, saveRun, submitGatewayRun, type Run, useRuns } from './runs'
import './studio.css'

const frameNames = ['start_image_url', 'end_image_url']
const runStatusOptions = [
  { value: '', label: 'Status All' },
  ...['Queued', 'Generating', 'Completed', 'Failed', 'Check status'].map((value) => ({ value, label: `Status ${value}` })),
]
const modelTabs = [
  ['Playground', 'play'], ['API', 'api'],
] as const
type Runner = 'fal' | VideoGateway
const equivalentFields = [
  ['start_image_url', 'image_url', 'first_frame_url'], ['end_image_url', 'last_frame_url'], ['audio', 'generate_audio'],
  ['reference_image_urls', 'image_urls'], ['reference_video_urls', 'video_urls'], ['reference_audio_urls', 'audio_urls'],
]

function alternateNames(name: string) {
  return [name, ...(equivalentFields.find((group) => group.includes(name)) ?? []).filter((key) => key !== name)]
}

function carryValue(value: unknown, field: Schema) {
  if (typeof value === 'string' && (field.type === 'number' || field.type === 'integer') && /^-?\d+(\.\d+)?$/.test(value)) value = Number(value)
  if (typeof value === 'number' && field.type === 'string') value = String(value)
  if (typeof value === 'string' && field.enum) {
    const match = value.toLowerCase()
    value = field.enum.find((choice) => typeof choice === 'string' && choice.toLowerCase() === match)
  }
  if (field.enum && !field.enum.some((choice) => choice === value)) return undefined
  if (Array.isArray(value) && field.maxItems != null && value.length > field.maxItems) return undefined
  if (typeof value === 'number' && (value < (field.minimum ?? -Infinity) || value > (field.maximum ?? Infinity))) return undefined
  return value
}

function readAttachment(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`))
    reader.readAsDataURL(file)
  })
}

function hasInput(values: Values, attachments: Files, name: string) {
  const value = values[name]
  return Boolean(attachments[name]?.length) || (value !== undefined && value !== null &&
    (typeof value !== 'string' || value.trim() !== '') &&
    (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || item.trim() !== '')))
}

function readInputJson(text: string, properties: Record<string, Schema>): Values {
  let parsed: unknown
  try { parsed = JSON.parse(text) }
  catch { throw new Error('Enter valid JSON for the model input.') }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Model input must be a JSON object.')
  }
  for (const name of Object.keys(parsed)) {
    if (!Object.hasOwn(properties, name)) throw new Error(`Unknown input field: ${name}.`)
    if (name === 'enable_safety_checker' || properties[name]['x-fal-ui']?.frozen || properties[name]['x-fal-ui']?.hidden) {
      throw new Error(`${fieldName(name, properties[name])} is only available through API calls.`)
    }
  }
  return parsed as Values
}

export function Studio({ initialEndpoint, configured, modelSuggestions, modelProviders }: {
  initialEndpoint: string
  configured: boolean
  modelSuggestions?: Model[]
  modelProviders?: string[]
}) {
  const router = useRouter()
  const isModelTemplate = !initialEndpoint
  const [tab, setTab] = useState<(typeof modelTabs)[number][0]>('Playground')
  const [picked, setPicked] = useState(initialEndpoint)
  const [pickedModel, setPickedModel] = useState<Model>()
  const [loaded, setLoaded] = useState<{ endpoint: string; detail?: ModelDetail; error?: string }>()
  const [schemaRequest, setSchemaRequest] = useState(0)
  const [runner, setRunner] = useState<Runner>('fal')
  const [gatewayCatalog, setGatewayCatalog] = useState<{ endpoint: string; options: GatewayOption[] }>()
  const [formRevision, setFormRevision] = useState(0)
  const [inputJson, setInputJson] = useState<string | null>(null)
  const inputId = useId()
  const [form, setForm] = useState<{ overrides: Values; useExample: boolean }>({ overrides: {}, useExample: true })
  const [files, setFiles] = useState<Files>({})
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const [selectedRun, setSelectedRun] = useState<string>()
  const [resultTab, setResultTab] = useState<'overview' | 'history'>('history')
  const [statusFilter, setStatusFilter] = useState('Completed')
  const [historyLayout, setHistoryLayout] = useState<'rows' | 'list' | 'grid'>('grid')
  const [composerWidth, setComposerWidth] = useState(448)
  const runForm = useRef<HTMLFormElement>(null)
  const drag = useRef<{ x: number; width: number }>(null)
  const lock = useRef(false)
  const modelRevision = useRef(0)
  const drafts = useRef<Partial<Record<Runner, { values: Values; files: Files }>>>({})
  const live = useLiveSession()
  const { stop: stopLive } = live
  const stopRealtime = useCallback(() => {
    modelRevision.current++
    stopLive()
  }, [stopLive])
  const runs = useRuns(configured)
  const run = runs.find((entry) => entry.id === selectedRun)
  const visibleRuns = runs.filter((entry) => entry.endpoint === picked && (!statusFilter || entry.status === statusFilter))
  const endpoint = picked
  const detail = loaded?.endpoint === endpoint ? loaded.detail : undefined
  const realtime = detail?.transport === 'webrtc'
  const schemaError = loaded?.endpoint === endpoint ? loaded.error : undefined
  const gatewayOptions = !realtime && gatewayCatalog?.endpoint === endpoint ? gatewayCatalog.options : []
  const gateway = gatewayOptions.find((entry) => entry.gateway === runner)
  const canRun = runner === 'fal' ? configured : gateway?.configured
  const falInputs = detail?.inputs
  const inputs = gateway?.inputs ?? falInputs
  const model = detail?.model
  const pickerModel = model ?? (pickedModel?.id === picked ? pickedModel : undefined)
  const title = !picked ? 'Select model' : pickerModel?.name ?? picked
  const properties = inputs?.properties ?? {}
  const required = inputs?.required ?? []
  const sharedFieldOrder = gateway && falInputs ? orderedFields(falInputs).flatMap((name) => {
    const match = alternateNames(name).find((candidate) => Object.hasOwn(properties, candidate))
    return match ? [match] : []
  }) : []
  const createFields = inputs ? [...new Set([...sharedFieldOrder, ...orderedFields(inputs)])]
    .filter((name) => name !== 'enable_safety_checker' && !properties[name]['x-fal-ui']?.hidden) : []
  const principalFields = detail?.primaryFields?.length ? new Set(detail.primaryFields.flatMap(alternateNames)) : undefined
  const primaryFields = principalFields ? createFields.filter((name) => principalFields.has(name)) : createFields
  const moreFields = principalFields ? createFields.filter((name) => !principalFields.has(name)) : []
  const example = detail?.playgroundExample
  const exampleValues = example ? Object.fromEntries(createFields.flatMap((name) => {
    const source = alternateNames(name).find((key) => Object.hasOwn(example.values, key))
    if (!source) return []
    const field = properties[name]
    const value = carryValue(example.values[source], field)
    if (value == null || value === '' || (typeof value === 'string' && field.maxLength != null && value.length > field.maxLength)) return []
    if (isMedia(name, field)) {
      const multiple = field.type === 'array' || name.endsWith('_urls')
      const links = Array.isArray(value) ? value : [value]
      if (!links.length || (!multiple && Array.isArray(value)) || links.some((link) =>
        typeof link !== 'string' || !(gateway ? /^https:\/\//i : /^https?:\/\//i).test(link) || !URL.canParse(link))) return []
      return [[name, multiple ? links : value]]
    }
    return [[name, value]]
  })) : undefined
  const values = form.useExample ? { ...exampleValues, ...form.overrides } : form.overrides
  const exampleReferences = Object.fromEntries(Object.entries(example?.values ?? {}).filter(([name]) =>
    isMedia(name, detail?.inputs?.properties?.[name])))

  useEffect(() => {
    if (!endpoint) return
    const controller = new AbortController()
    void readApi<ModelDetail>('/api/models?id=' + encodeURIComponent(endpoint), controller.signal)
      .then((result) => { if (!controller.signal.aborted) setLoaded({ endpoint, detail: result }) })
      .catch((problem) => { if (!controller.signal.aborted) setLoaded({ endpoint, error: errorMessage(problem) }) })
    return () => controller.abort()
  }, [endpoint, schemaRequest])

  useEffect(() => {
    if (!endpoint) return
    const controller = new AbortController()
    void readApi<{ options: GatewayOption[] }>('/api/video-gateways?endpoint=' + encodeURIComponent(endpoint), controller.signal)
      .then(({ options }) => { if (!controller.signal.aborted) setGatewayCatalog({ endpoint, options }) })
      .catch(() => {})
    return () => controller.abort()
  }, [endpoint, schemaRequest])

  function selectModel(next: string, entry?: Model) {
    setTab('Playground')
    setPicked(next)
    setPickedModel(entry)
    setError('')
    if (next !== picked) {
      stopRealtime()
      setInputJson(null)
      setRunner('fal')
      drafts.current = {}
      const prompt = values.prompt
      setForm({ overrides: typeof prompt === 'string' && prompt && prompt !== exampleValues?.prompt ? { prompt } : {}, useExample: true })
      setFiles({})
      setSelectedRun(undefined)
    }
  }

  function navigateModel(next: string, entry?: Model) {
    const url = '/models/' + next.split('/').map(encodeURIComponent).join('/')
    if (isModelTemplate) {
      router.push(url)
      return
    }
    selectModel(next, entry)
    if (next !== picked) window.history.pushState(null, '', url)
  }

  const restoreModel = useEffectEvent(() => {
    const match = window.location.pathname.match(/^\/models\/([\w.-]+(?:\/[\w.-]+)+)$/)
    if (!match) return
    const id = match[1]
    if (id !== picked && isAllowedFalEndpoint(id)) selectModel(id)
  })

  useEffect(() => {
    if (isModelTemplate) return
    const listener = () => restoreModel()
    window.addEventListener('popstate', listener)
    return () => window.removeEventListener('popstate', listener)
  }, [isModelTemplate])

  function setValue(name: string, value: unknown) {
    setForm((current) => ({ ...current, overrides: { ...current.overrides, [name]: value } }))
  }

  function setAttachments(name: string, value: File[]) {
    setFiles((current) => ({ ...current, [name]: value }))
  }

  function chooseInputMode(mode: 'schema' | 'json') {
    if (mode === 'json' && inputJson === null) {
      const view = Object.fromEntries(Object.entries(values).filter(([name, value]) => value != null && value !== '' &&
        createFields.includes(name) && !properties[name]['x-fal-ui']?.frozen))
      setInputJson(JSON.stringify(view, null, 2))
      setError('')
    }
    if (mode === 'schema' && inputJson !== null) {
      try {
        const input = readInputJson(inputJson, properties)
        getValues(input, properties, true)
        setForm({ overrides: input, useExample: false })
        setInputJson(null)
        setError('')
      } catch (problem) {
        setError(errorMessage(problem))
      }
    }
  }

  function selectRunner(value: string) {
    const nextGateway = gatewayOptions.find((option) => option.gateway === value)
    const next = value === 'fal' ? 'fal' : nextGateway?.gateway
    if (!next || next === runner) return
    let currentValues = values
    if (inputJson !== null) {
      try {
        currentValues = readInputJson(inputJson, properties)
        getValues(currentValues, properties, true)
      } catch (problem) {
        setError(errorMessage(problem))
        return
      }
    }
    const nextProperties = (nextGateway?.inputs ?? detail?.inputs)?.properties ?? {}
    drafts.current[runner] = { values: currentValues, files }
    const priorDraft = drafts.current[next]
    const nextValues = { ...priorDraft?.values }
    const nextFiles = { ...priorDraft?.files }
    for (const [name, field] of Object.entries(nextProperties)) {
      const source = alternateNames(name).find((key) => Object.hasOwn(properties, key))
      if (!source) continue
      const media = nextGateway?.media[name]
      const currentValue = carryValue(currentValues[source], field)
      const links = Array.isArray(currentValue) ? currentValue : [currentValue]
      const acceptableLinks = !media || links.every((link) => link == null || link === '' ||
        (typeof link === 'string' && (/^https:\/\//i.test(link) || assetReferenceKey(link))))
      if (acceptableLinks && (currentValue !== undefined || !hasInput(currentValues, files, source))) nextValues[name] = currentValue
      const items = files[source] ?? []
      const acceptableFiles = !media || items.every((file) => media.uploadBytes != null && file.size <= media.uploadBytes &&
        (!media.formats || media.formats.includes(file.name.split('.').at(-1)?.toLowerCase() ?? '')))
      if (acceptableFiles && (items.length || !gateway?.media[source] || gateway.media[source].uploadBytes)) {
        if (field.maxItems == null || items.length + links.filter(Boolean).length <= field.maxItems) nextFiles[name] = items
      }
      if (nextFiles[name]?.length && currentValue && field.type !== 'array') delete nextFiles[name]
    }
    stopRealtime()
    setRunner(next)
    setInputJson(null)
    setForm({ overrides: nextValues, useExample: false })
    setFiles(nextFiles)
    setError('')
    setFormRevision((revision) => revision + 1)
  }

  function reset() {
    stopRealtime()
    setInputJson((current) => current === null ? null : '{}')
    setForm({ overrides: {}, useExample: false })
    setFiles({})
    drafts.current = {}
    setError('')
    setFormRevision((revision) => revision + 1)
  }

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (lock.current || !canRun || !inputs || live.stage) return
    const revision = modelRevision.current
    lock.current = true
    setGenerating(true)
    setError('')
    try {
      const requestValues = inputJson === null ? values : readInputJson(inputJson, properties)
      const valuesWithFiles = { ...requestValues }
      if (gateway && valuesWithFiles.generate_audio == null && typeof properties.generate_audio?.default === 'boolean') {
        valuesWithFiles.generate_audio = properties.generate_audio.default
      }
      for (const [name, items] of Object.entries(files)) {
        if (!properties[name] || !items.length) continue
        const current = requestValues[name]
        valuesWithFiles[name] = properties[name].type === 'array' || name.endsWith('_urls')
          ? [...(Array.isArray(current) ? current : []), ...items]
          : items[0]
      }
      const validated = getValues(valuesWithFiles, properties, true)
      for (const name of required) {
        if (properties[name]?.['x-fal-ui']?.frozen) continue
        if (!hasInput(validated, files, name) && properties[name]?.default == null) throw new Error(`Add ${fieldName(name, properties[name] ?? {}).toLowerCase()} before generating.`)
      }
      const needsEitherFrame = !gateway && endpoint.startsWith('alibaba/happy-wan/') && endpoint.endsWith('/image-to-video')
      if (needsEitherFrame && !frameNames.some((name) => hasInput(validated, files, name))) {
        throw new Error('Add a start or end frame.')
      }
      if (gateway && Object.values(files).flat().reduce((total, file) => total + Math.ceil(file.size / 3) * 4, 0) >= maxVideoRequestBytes) {
        throw new Error('The attachments exceed the gateway request limit. Use HTTPS URLs or smaller files.')
      }
      const input = await uploadInputFiles(validated, gateway ? readAttachment : (file) => fal.storage.upload(file))
      if (revision !== modelRevision.current) return
      if (realtime) {
        live.start(endpoint, input)
        return
      }
      const id = gateway ? await submitGatewayRun(endpoint, gateway.gateway, input) : (await fal.queue.submit(endpoint, { input })).request_id
      saveRun({
        id, endpoint, model: title, gateway: gateway?.gateway, started: new Date().toISOString(),
        prompt: typeof input.prompt === 'string' ? input.prompt : '', status: 'Queued',
      })
      if (revision === modelRevision.current) {
        setSelectedRun(id)
        setResultTab('history')
      }
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      lock.current = false
      setGenerating(false)
    }
  }

  function openRun(entry: Run) {
    setSelectedRun(entry.id)
    setTab('Playground')
    setResultTab('history')
  }

  function displayField(name: string) {
    const field = properties[name]
    const title = gateway && alternateNames(name).map((candidate) => falInputs?.properties?.[candidate]?.title).find(Boolean)
    return title ? { ...field, title } : field
  }

  function mediaField(name: string) {
    return <MediaField key={name} name={name} field={displayField(name)} value={values[name]} files={files[name] ?? []}
      required={required.includes(name)} gatewayMedia={gateway?.media[name]} detailed createPage onChange={(value, items) => {
        setValue(name, value)
        if (items) setAttachments(name, items)
      }} />
  }

  function promptReferences(): PromptReferences | undefined {
    const names = createFields.filter((name) => isMedia(name, properties[name]) && !properties[name]['x-fal-ui']?.frozen)
    if (!names.length) return undefined
    const entityField = names.find((name) => (name === 'reference_image_urls' || name === 'image_urls') && properties[name].type === 'array')
    const choices = names.flatMap((name) => {
      const field = displayField(name)
      const multiple = field.type === 'array' || name.endsWith('_urls')
      const kind = gateway?.media[name]?.kind ?? mediaKind(name)
      const label = fieldName(name, field)
      const sourceVideo = name === 'video_url' && endpoint.startsWith('alibaba/happy-wan/') && /\/(edit|extend)-video$/.test(endpoint)
      const hasSourceVideo = kind === 'video' && multiple && names.includes('video_url') &&
        endpoint.startsWith('alibaba/happy-wan/') && /\/(edit|extend)-video$/.test(endpoint)
      return inputMedia(values[name], files[name] ?? [], multiple).map((input, index) => {
        const reference = kind && (multiple || sourceVideo) ? referenceLabel(kind, index + Number(hasSourceVideo)) : label
        return { id: `${name}-${index}`, label: reference,
          detail: (typeof input === 'string' ? inputFilename(input) : input.name) || label, insert: reference }
      })
    })
    return {
      inputs: choices,
      entities: entityField ? {
        current: inputMedia(values[entityField], files[entityField] ?? [], true),
        limit: properties[entityField].maxItems ?? Infinity,
        gateway: gateway?.media[entityField],
        onAttach: (links, attachments) => { setValue(entityField, links); setAttachments(entityField, attachments) },
      } : undefined,
    }
  }

  function modelField(name: string) {
    const schema = displayField(name)
    const field = /^minimax\/h3-max(?:-turbo)?\//.test(endpoint) && name === 'prompt_expansion_mode' && !schema.enum
      // fal exposes these choices in the H3 Max playground. Its API describes the field as a string.
      ? { ...schema, enum: ['disabled', 'balanced', 'quality'] }
      : schema
    return <ModelField key={name} name={name} field={field} required={required.includes(name)}
      value={values[name]} onChange={(value) => setValue(name, value)} detailed createPage
      promptReferences={name === 'prompt' ? promptReferences() : undefined} />
  }

  const history = (
    <section className="fc-history">
      <div className="fc-history-toolbar">
        <div className="fc-tabs" aria-label="Result details">
          <button type="button" aria-pressed={resultTab === 'overview'} onClick={() => setResultTab('overview')}>Overview</button>
          <button type="button" aria-pressed={resultTab === 'history'} onClick={() => setResultTab('history')}>History</button>
        </div>
        {resultTab === 'history' && <div className="fc-history-filters">
          <StudioSelect className="fc-small" label="Filter by run status" value={statusFilter} options={runStatusOptions} onChange={setStatusFilter} />
          <div className="fc-tabs fc-history-layout" aria-label="History layout">
            <button type="button" aria-label="Compact list" aria-pressed={historyLayout === 'rows'} onClick={() => setHistoryLayout('rows')}><StudioIcon name="compact" size={15} /></button>
            <button type="button" aria-label="List" aria-pressed={historyLayout === 'list'} onClick={() => setHistoryLayout('list')}><StudioIcon name="list" size={15} /></button>
            <button type="button" aria-label="Grid" aria-pressed={historyLayout === 'grid'} onClick={() => setHistoryLayout('grid')}><StudioIcon name="grid" size={14} /></button>
          </div>
        </div>}
      </div>
      {resultTab === 'overview' ? <div className="fc-overview"><strong>{title}</strong><p>{run?.prompt ?? model?.description}</p></div> :
        <div className="fc-history-items" data-layout={historyLayout}>
          {!visibleRuns.length && <div className="fc-empty-history"><History size={19} /><strong>No runs yet</strong><p>Runs you start here stay listed, even after you leave the page.</p></div>}
          {visibleRuns.map((entry) => <button className="fc-run-row" type="button" key={entry.id} aria-pressed={entry.id === selectedRun} onClick={() => openRun(entry)}>
            <span className="fc-run-icon"><StudioIcon name="video" /></span>
            <span className="fc-run-label"><strong>{entry.prompt || entry.model}</strong><small>{entry.model} · {gatewayLabels[entry.gateway ?? 'fal']} · {new Date(entry.started).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</small></span>
            <span className="fc-run-status" data-status={entry.status}>{entry.status}</span>
          </button>)}
        </div>}
    </section>
  )

  const composer = (
    <form className="fc-composer" ref={runForm} onSubmit={generate} aria-label="Input"
      onKeyDown={(event) => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); runForm.current?.requestSubmit() } }}>
      <div className="fc-panel-header fc-input-header">
        <h2>Input</h2>
        <div className="fc-input-tools">
          {detail && gatewayOptions.length > 0 && <div className="fc-runner">
            <span>Run with</span>
            <StudioSelect className="fc-small" label="Run with" value={runner} onChange={selectRunner} disabled={generating}
              options={[{ value: 'fal', label: gatewayLabels.fal }, ...gatewayOptions.map(({ gateway }) => ({ value: gateway, label: gatewayLabels[gateway] }))]} />
          </div>}
          {inputs && <div className="fc-input-modes" role="group" aria-label="Input format">
            <button type="button" aria-pressed={inputJson === null} aria-controls={inputId} onClick={() => chooseInputMode('schema')}>Schema</button>
            <button type="button" aria-pressed={inputJson !== null} aria-controls={inputId} onClick={() => chooseInputMode('json')}>JSON</button>
          </div>}
        </div>
      </div>
      <div id={inputId} className={`fc-composer-inner${inputJson === null ? '' : ' fc-input-json'}`} key={formRevision}>
        {!endpoint ? null : schemaError ? <div className="fc-state"><span role="alert">{schemaError}</span><button className="fc-secondary" type="button" onClick={() => { setLoaded(undefined); setSchemaRequest(schemaRequest + 1) }}>Retry</button></div> :
          !detail ? <p className="fc-state"><LoaderCircle className="fc-spin" size={17} /> Loading inputs…</p> :
            !inputs ? <p className="fc-state">This endpoint has no playground input schema.</p> :
              inputJson !== null ? <textarea className="fc-json-editor" aria-label="JSON editor" spellCheck={false}
                value={inputJson} onChange={(event) => { setInputJson(event.target.value); setError('') }} /> :
              <>
                {primaryFields.map((name) => isMedia(name, properties[name]) ? mediaField(name) : modelField(name))}
                {moreFields.length > 0 && <details className="fc-additional-inputs">
                  <summary>Additional settings</summary>
                  <div>{moreFields.map((name) => isMedia(name, properties[name]) ? mediaField(name) : modelField(name))}</div>
                </details>}
              </>}
      </div>
      <div className="fc-composer-footer">
        {(error || live.problem) && <p className="fc-field-error" role="alert">{error || live.problem}</p>}
        {gateway && !gateway.configured && <p className="fc-gateway-key"><Link href="/settings">{addGatewayKey(gateway.gateway)}</Link> to run this model.</p>}
        {detail && !gateway && <ModelPricing key={endpoint} endpoint={endpoint} />}
        <div className="fc-submit-row">
          <button type="button" className="fc-secondary" disabled={!endpoint || Boolean(live.stage)} onClick={reset}>Reset</button>
          {realtime && live.stage ? (
            <button type="button" className="fc-primary" onClick={stopRealtime}>End session</button>
          ) : <button type="submit" className="fc-primary" disabled={!canRun || generating || !inputs}>
            {generating && <LoaderCircle className="fc-spin" size={15} />}
            {!generating && <StudioIcon name="play" filled />}
            {generating ? 'Submitting…' : realtime ? 'Start session' : 'Run'}
            <kbd>Ctrl ↵</kbd>
          </button>}
        </div>
      </div>
    </form>
  )

  const result = realtime && (live.stage || !Object.keys(exampleReferences).length)
    ? <LivePreview key={endpoint} live={live} /> : <Preview key={endpoint} run={run}
      exampleOutput={example?.output}
      exampleReferences={exampleReferences} showFormatPicker
    onCheck={(entry) => saveRun({ ...entry, status: 'Queued', note: undefined })} />
  const splitter = (
    <div className="fc-splitter" role="separator" tabIndex={0} aria-label="Resize the composer" aria-orientation="vertical"
      aria-valuemin={300} aria-valuemax={640} aria-valuenow={composerWidth}
      onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); drag.current = { x: event.clientX, width: composerWidth } }}
      onPointerMove={(event) => {
        if (drag.current) setComposerWidth(Math.max(300, Math.min(640, drag.current.width + event.clientX - drag.current.x)))
      }}
      onLostPointerCapture={() => { drag.current = null }}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        setComposerWidth((width) => Math.max(300, Math.min(640, width + (event.key === 'ArrowRight' ? 10 : -10))))
      }} />
  )

  return (
    <div className="fc-app fc-model-page fc-create-page" style={{ '--fc-composer-width': composerWidth + 'px' } as CSSProperties}>
      <StudioHeader onCatalogNavigate={stopRealtime} onModelSelect={(entry) => navigateModel(entry.id, entry)} />
      <main id="main-content" className="fc-main">
        <div className="fc-model-heading">
          <h1 className="fc-visually-hidden">{title}</h1>
          {isModelTemplate ? <ModelPicker suggestions={modelSuggestions} providers={modelProviders} onChange={(entry) => navigateModel(entry.id, entry)} />
            : <ModelBreadcrumb endpoint={picked} model={pickerModel} modes={detail?.variants} onChange={navigateModel} />}
        </div>
        <nav className="fc-model-tabs" aria-label="Model pages">
          {modelTabs.map(([name, icon]) => (
            <button type="button" key={name} aria-current={tab === name ? 'page' : undefined}
              disabled={!endpoint && name === 'API'} onClick={() => { if (name !== 'Playground') stopRealtime(); setTab(name) }}><StudioIcon name={icon} size={14} /> {name}</button>
          ))}
        </nav>
        {tab === 'Playground' ? (
          <div className="fc-model-workspace">{composer}{splitter}<div className="fc-model-canvas">{result}{!realtime && history}</div></div>
        ) : (
          <section className="fc-model-api" aria-label="API">
            <pre><code>{gateway?.model ?? (realtime ? picked : `import { fal } from "@fal-ai/client";\n\nconst result = await fal.subscribe("${picked}", {\n  input: ${JSON.stringify({ ...exampleValues, ...(values.prompt != null && { prompt: values.prompt }) }, null, 2)}\n});`)}</code></pre>
          </section>
        )}
      </main>
    </div>
  )
}
