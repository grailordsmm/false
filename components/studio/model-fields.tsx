/* eslint-disable @next/next/no-img-element */
'use client'

import { useEffect, useId, useRef, useState } from 'react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { Braces, Link2, LockKeyhole, RefreshCw } from 'lucide-react'
import { assetReferenceKey, signAssetReference } from '@/lib/asset-cloud-client'
import type { Asset } from '@/lib/asset-library'
import { orderedFields, type Schema } from '@/lib/fal-catalog'
import type { GatewayMedia } from '@/lib/video-gateway'
import { AssetPicker } from './asset-picker'
import { PromptInput, type PromptReferences } from './prompt-input'
import { assetInput, fileExtensions, inputFilename, inputMedia, mediaKind } from './prompt-references'
import { StudioIcon } from './studio-icons'
import { StudioSelect } from './studio-select'

export type Values = Record<string, unknown>
export type Files = Record<string, File[]>

export function isMedia(name: string, field?: Schema) {
  const item = field?.type === 'array' ? field.items : field
  return (!item?.type || item.type === 'string') && !item?.properties &&
    /(?:image|frame|video|audio|mask|file|media)(?:_[a-z]+)?_urls?$/.test(name)
}

function videoFrame(file: File, last: boolean) {
  return new Promise<File>((resolve, reject) => {
    const video = document.createElement('video')
    const source = URL.createObjectURL(file)
    function release() {
      window.clearTimeout(timeout)
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(source)
    }
    function fail() {
      release()
      reject(new Error('This video could not be read. Try an image or an MP4 your browser can play.'))
    }
    function capture() {
      const canvas = document.createElement('canvas')
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      const context = canvas.getContext('2d')
      if (!context || !canvas.width || !canvas.height) return fail()
      context.drawImage(video, 0, 0)
      canvas.toBlob((blob) => {
        if (!blob) return fail()
        release()
        resolve(new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }))
      }, 'image/jpeg', 0.94)
    }
    const timeout = window.setTimeout(fail, 10000)
    video.muted = true
    video.playsInline = true
    video.onerror = fail
    video.onloadeddata = () => {
      if (last && Number.isFinite(video.duration) && video.duration > .05) {
        video.onseeked = capture
        video.currentTime = video.duration - .05
      } else {
        capture()
      }
    }
    video.src = source
  })
}

export function fieldName(name: string, field: Schema) {
  if (name === 'start_image_url') return 'Start frame'
  if (name === 'end_image_url') return 'End frame'
  if (name === 'duration') return 'Duration (seconds)'
  return field.title ?? name.replaceAll('_', ' ').replace(/^./, (letter) => letter.toUpperCase())
}

function FieldCaption({ id, title, field, required, media = false }: {
  id?: string; title: string; field: Schema; required: boolean; media?: boolean
}) {
  const helpId = useId()
  const type = media ? 'file' : field.enum ? 'enum' : field.type === 'integer' ? 'int' :
    field.type === 'boolean' ? 'bool' : field.type ?? 'JSON'
  const typeIcon = media ? 'paperclip' : type === 'enum' || type === 'array' ? 'enum' :
    type === 'int' || type === 'number' ? 'hash' : type === 'bool' ? 'check' : type === 'string' ? 'text' : undefined
  const metadata = required ? 'required' : field.default !== undefined ? `Default: ${JSON.stringify(field.default)}` : 'optional'
  return (
    <span className="fc-field-caption">
      {id ? <label className="fc-field-heading" htmlFor={id}>{title}</label> : <span className="fc-field-heading">{title}</span>}
      {field.description && <span className="fc-field-help">
        <button type="button" aria-label={`About ${title}`} aria-describedby={helpId}><StudioIcon name="info" size={12} /></button>
        <span id={helpId} role="tooltip">{field.description}</span>
      </span>}
      <code className="fc-input-type">{typeIcon ? <StudioIcon name={typeIcon} size={10} /> : <Braces size={10} aria-hidden="true" />}{type}</code>
      {field['x-fal-ui']?.frozen && <span className="fc-input-type"><LockKeyhole size={12} aria-hidden="true" />API only</span>}
      <small className="fc-input-metadata" title={metadata}>{metadata}</small>
    </span>
  )
}

function ApiOnlyField({ title, field, required, media = false }: {
  title: string; field: Schema; required: boolean; media?: boolean
}) {
  const id = useId()
  const descriptionId = useId()
  const shown = field.default === undefined ? '' : typeof field.default === 'string' ? field.default : JSON.stringify(field.default)
  return <div className="fc-field">
    <FieldCaption id={id} title={title} field={field} required={required} media={media} />
    {field.enum ? <StudioSelect id={id} className="fc-select-field" disabled
      value={field.default === undefined ? undefined : String(field.default)} placeholder="API only"
      options={field.enum.map((option) => ({ value: String(option), label: String(option) }))}
      onChange={() => {}} /> : <input id={id} className="fc-control" value={shown} disabled aria-describedby={descriptionId} />}
    <p id={descriptionId} className="fc-api-only">This property is only available through API calls.</p>
  </div>
}

function AttachedImage({ file, onRemove }: { file: File; onRemove: () => void }) {
  const image = useRef<HTMLImageElement>(null)
  const [unreadable, setUnreadable] = useState<File>()

  useEffect(() => {
    const element = image.current
    if (!element) return
    const url = URL.createObjectURL(file)
    element.src = url
    return () => {
      element.removeAttribute('src')
      URL.revokeObjectURL(url)
    }
  }, [file])

  return (
    <div className="fc-input-thumbnail" title={file.name}>
      <img ref={image} alt={file.name} hidden={unreadable === file} onError={() => setUnreadable(file)} />
      {unreadable === file && <span className="fc-image-filename">{file.name}</span>}
      <button className="fc-icon-button" type="button" aria-label={`Remove ${file.name}`} onClick={onRemove}><StudioIcon name="close" size={13} /></button>
    </div>
  )
}

function previewableMedia(url: string) {
  return Boolean(assetReferenceKey(url)) || (/^https?:\/\//i.test(url) && URL.canParse(url))
}

function AttachedVideo({ source, index, onRemove }: { source: string | File; index: number; onRemove: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const [unreadable, setUnreadable] = useState<string | File>()
  const name = typeof source === 'string' ? inputFilename(source) || 'Video' : source.name
  const src = typeof source === 'string' ? source : undefined
  const label = `Video ${index + 1}`
  const failed = unreadable === source

  useEffect(() => {
    const element = video.current ?? image.current
    if (typeof source === 'string' || !element) return
    const url = URL.createObjectURL(source)
    element.src = url
    return () => {
      element.removeAttribute('src')
      if (element instanceof HTMLVideoElement) element.load()
      URL.revokeObjectURL(url)
    }
  }, [source])

  return <div className="fc-video-thumbnail" title={name}>
    {name.toLowerCase().endsWith('.gif') ?
      <img ref={image} src={src} alt={label} hidden={failed} onError={() => setUnreadable(source)} /> :
      <video ref={video} src={src} autoPlay muted loop playsInline preload="auto" aria-label={label}
        hidden={failed} onError={() => setUnreadable(source)} />}
    {failed && <span className="fc-image-filename">{name}</span>}
    <span className="fc-video-thumbnail-label">{label}</span>
    <span className="fc-video-thumbnail-icon" aria-hidden="true"><StudioIcon name="video" size={12} /></span>
    <button className="fc-icon-button" type="button" aria-label={`Remove ${label}: ${name}`} onClick={onRemove}><StudioIcon name="close" size={12} /></button>
  </div>
}

export function MediaField({ name, field, value, files, required, onChange, detailed = false, createPage = false, gatewayMedia }: {
  name: string
  field: Schema
  value: unknown
  files: File[]
  required: boolean
  onChange: (value: unknown, files?: File[]) => void
  detailed?: boolean
  createPage?: boolean
  gatewayMedia?: GatewayMedia
}) {
  const id = useId()
  const upload = useRef<HTMLInputElement>(null)
  const addMedia = useRef<HTMLButtonElement>(null)
  const openingPicker = useRef(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [showUrl, setShowUrl] = useState(createPage && typeof value === 'string' && previewableMedia(value))
  const [draftUrl, setDraftUrl] = useState('')
  const [dragging, setDragging] = useState(false)
  const [fileError, setFileError] = useState('')
  const multiple = field.type === 'array' || name.endsWith('_urls')
  const media = mediaKind(name)
  const imagePreviews = createPage && media === 'image'
  const frame = !detailed && (name === 'start_image_url' || name === 'end_image_url')
  const title = detailed ? field.title ?? fieldName(name, field) : fieldName(name, field)
  const inputValue = Array.isArray(value) ? value.join('\n') : String(value ?? '')
  const urlOk = previewableMedia(inputValue)
  const urls = Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  const urlOnly = Boolean(gatewayMedia && !gatewayMedia.uploadBytes)
  const extensions = !urlOnly && createPage && media ? gatewayMedia?.formats ?? fileExtensions[media] : undefined
  const remaining = multiple ? Math.max(0, (field.maxItems ?? Infinity) - urls.length - files.length) : 1
  const limitReached = remaining === 0
  const urlText = multiple ? draftUrl : inputValue
  const validUrl = (gatewayMedia ? /^https:\/\//i : /^https?:\/\//i).test(urlText.trim()) && URL.canParse(urlText.trim())

  function acceptsFile(file: File) {
    return extensions ? extensions.includes(file.name.split('.').at(-1)?.toLowerCase() ?? '') :
      !media || file.type.startsWith(media + '/') || (frame && file.type.startsWith('video/'))
  }

  function acceptsAsset(asset: Asset) {
    return assetInput(asset, media, gatewayMedia) !== undefined
  }

  function selectAssets(assets: Asset[]) {
    const links: string[] = []
    const attachments: File[] = []
    for (const asset of assets.filter(acceptsAsset).slice(0, remaining)) {
      if ('file' in asset) attachments.push(asset.file)
      else links.push(asset.url)
    }
    if (links.length || attachments.length) {
      if (multiple) onChange([...urls, ...links], [...files, ...attachments])
      else { onChange(links[0], attachments); setShowUrl(Boolean(links.length)) }
      setFileError('')
    }
    setPickerOpen(false)
  }

  async function chooseFiles(incoming: File[]) {
    if (urlOnly) return
    const accepted = incoming.filter(acceptsFile)
    setFileError(incoming.length !== accepted.length ? `Choose ${media} files for this field.` : '')
    if (gatewayMedia?.uploadBytes && accepted.some((file) => file.size > gatewayMedia.uploadBytes!)) {
      setFileError(`Choose a file under ${Math.floor(gatewayMedia.uploadBytes / (1024 * 1024))} MB.`)
      return
    }
    if (createPage && multiple && field.maxItems != null && urls.length + files.length + accepted.length > field.maxItems) {
      setFileError(`Add at most ${field.maxItems} files.`)
      return
    }
    if (accepted.length) {
      try {
        const first = accepted[0]
        if (multiple) onChange(value, [...files, ...accepted])
        else onChange(undefined, [frame && first.type.startsWith('video/') ? await videoFrame(first, name === 'start_image_url') : first])
      } catch (problem) {
        setFileError(problem instanceof Error ? problem.message : 'Could not load the file.')
      }
    }
  }

  const fileInput = (
    <input ref={upload} id={id} type="file" accept={extensions?.map((ext) => '.' + ext).join(',') ?? (frame ? 'image/*,video/*' : media ? media + '/*' : undefined)} multiple={multiple} className="fc-visually-hidden"
      tabIndex={createPage ? -1 : undefined} aria-hidden={createPage || undefined}
      aria-label={`Upload ${title.toLowerCase()}`} onChange={(event) => {
        chooseFiles(Array.from(event.currentTarget.files ?? []))
        event.currentTarget.value = ''
      }} />
  )

  const urlInput = (
    multiple ? (
      <textarea id={id + '-url'} className="fc-control fc-url-input" aria-label={`${title} URLs`} placeholder="One URL per line" rows={2} value={inputValue}
        onChange={(event) => onChange(event.target.value.split('\n'))} />
    ) : (
      <input id={id + '-url'} className="fc-control fc-url-input" type="url" aria-label={title} placeholder={`Paste ${media || 'file'} URL`} value={inputValue}
        onChange={(event) => { onChange(event.target.value, []); setShowUrl(false) }} />
    )
  )

  const attachments = files.map((file, index) => {
    const key = `${file.name}-${file.lastModified}-${index}`
    const remove = () => onChange(value, files.filter((_, i) => i !== index))
    if (imagePreviews) return <AttachedImage key={key} file={file} onRemove={remove} />
    if (media === 'video') return <AttachedVideo key={key} source={file} index={urls.length + index} onRemove={remove} />
    return (
      <div className="fc-file" key={key}>
        <span>{file.name}</span>
        <button className="fc-icon-button" type="button" aria-label={`Remove ${file.name}`} onClick={remove}><StudioIcon name="close" size={13} /></button>
      </div>
    )
  })

  function addUrl() {
    if (!validUrl || limitReached) return
    if (multiple) {
      onChange([...urls, urlText.trim()])
      setDraftUrl('')
    } else {
      onChange(urlText.trim())
      setShowUrl(true)
    }
    setFileError('')
  }

  const mediaPreview = createPage && media !== 'video' && !multiple && showUrl && urlOk && !files.length && (
    <div className={media === 'image' ? 'fc-input-thumbnail' : 'fc-asset-preview'}>
      {media === 'image' ? <img src={inputValue} alt={title} /> :
        media === 'audio' ? <audio src={inputValue} preload="metadata" controls /> : <span>{inputValue}</span>}
      <button className="fc-icon-button" type="button" aria-label={`Remove ${title}`} onClick={() => { onChange(undefined); setShowUrl(false) }}><StudioIcon name="close" size={13} /></button>
    </div>
  )
  const videoUrls = createPage && media === 'video' ? multiple ? urls : showUrl && urlOk && !files.length ? [inputValue] : [] : []
  const videoCount = videoUrls.length + files.length
  const videoSize = videoUrls.length === 0 && files.length > 0
    ? new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(files.reduce((size, file) => size + file.size, 0) / 1_048_576)
    : null

  if (detailed && field['x-fal-ui']?.frozen) return <ApiOnlyField title={title} field={field} required={required} media />

  if (detailed) return (
    <div className={`fc-media-field fc-media-detailed${dragging ? ' is-dragging' : ''}`}
      onDragOver={(event) => { event.preventDefault(); setDragging(!urlOnly) }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => { event.preventDefault(); setDragging(false); chooseFiles(Array.from(event.dataTransfer.files)) }}
      onPaste={(event) => {
        const attachments = Array.from(event.clipboardData.files)
        if (!urlOnly && attachments.length) { event.preventDefault(); chooseFiles(attachments) }
      }}>
      <FieldCaption id={id + '-url'} title={title} field={field} required={required} media />
      <div className="fc-media-input-row">
        {!urlOnly && fileInput}
        {createPage ? <>
          <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger ref={addMedia} className="fc-secondary fc-media-add" type="button" disabled={limitReached}>
              <StudioIcon name={media === 'image' ? 'frame' : media === 'audio' ? 'waveform' : media || 'uploadFile'} /> Add {media || 'file'} <StudioIcon name="down" />
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content className="fc-media-menu" align="start" sideOffset={4}
                onCloseAutoFocus={(event) => {
                  if (openingPicker.current) { event.preventDefault(); openingPicker.current = false }
                }}>
                <DropdownMenu.Item disabled={urlOnly} onSelect={() => upload.current?.click()}><StudioIcon name="uploadFile" size={15} /> Upload</DropdownMenu.Item>
                <DropdownMenu.Item onSelect={() => { openingPicker.current = true; setPickerOpen(true) }}><StudioIcon name="search" size={15} /> Search assets</DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
          <input id={id + '-url'} className="fc-control fc-url-input" type="text" inputMode="url" spellCheck={false}
            placeholder={urlOnly ? 'Paste a public HTTPS URL' : `Paste ${media || 'file'} URL`} value={urlText} disabled={limitReached}
            aria-required={required && !files.length && !urls.length}
            onChange={(event) => {
              if (multiple) setDraftUrl(event.target.value)
              else { onChange(event.target.value, []); setShowUrl(false) }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) { event.preventDefault(); addUrl() }
            }} />
          <button className="fc-secondary fc-add-url" type="button" disabled={!validUrl || limitReached} onClick={addUrl}>Add URL</button>
        </> : <>
          <label className="fc-secondary" htmlFor={id}><StudioIcon name="frame" /> Add {media || 'file'} <StudioIcon name="down" size={13} /></label>
          {urlInput}
          {!multiple && <button className="fc-secondary" type="button" disabled={!urlOk} onClick={() => setShowUrl(true)}>Add URL</button>}
        </>}
      </div>
      {createPage && <p className="fc-inline-help">
        {urlOnly ? 'Paste a public HTTPS URL or choose an asset.' : 'Drop a file here, paste it from your clipboard, or enter its URL.'}
        {extensions && <> Accepted file types: {extensions.join(', ')}.</>}
      </p>}
      {!createPage && media === 'image' && urlOk && !files.length && (showUrl || inputValue.startsWith('https://v3b.fal.media/')) && (
        <div className="fc-input-thumbnail"><img src={inputValue} alt={title} /><button className="fc-icon-button" type="button" aria-label={`Remove ${title}`} onClick={() => onChange(undefined)}><StudioIcon name="close" size={13} /></button></div>
      )}
      {mediaPreview}
      {media === 'video' && videoCount > 0 && <>
        <div className="fc-reference-videos">
          {videoUrls.map((url, index) => {
            const remove = () => {
              onChange(multiple ? urls.filter((_, i) => i !== index) : undefined)
              if (!multiple) setShowUrl(false)
            }
            return previewableMedia(url) ? <AttachedVideo key={url + index} source={url} index={index} onRemove={remove} /> :
              <div className="fc-file" key={url + index}><span>{url}</span>
                <button className="fc-icon-button" type="button" aria-label={`Remove ${title} ${index + 1}`} onClick={remove}><StudioIcon name="close" size={13} /></button>
              </div>
          })}
          {attachments}
        </div>
        <p className="fc-reference-video-count">{videoCount} {videoCount === 1 ? 'video' : 'videos'} added{videoSize !== null && ` · ${videoSize} MB`}</p>
      </>}
      {createPage && media !== 'video' && ((multiple && urls.length > 0) || (imagePreviews && attachments.length > 0)) && (
        <div className={imagePreviews ? 'fc-reference-images' : 'fc-reference-files'}>
          {multiple && urls.map((url, index) => {
            const showImage = imagePreviews && previewableMedia(url)
            return (
              <div className={showImage ? 'fc-input-thumbnail' : 'fc-file'} key={url + index}>
                {showImage ? <img src={url} alt={`Selected image ${index + 1}`} title={url} loading="lazy" referrerPolicy="no-referrer" /> : <span title={url}>{url}</span>}
                <button className="fc-icon-button" type="button" aria-label={`Remove ${title} ${index + 1}`} onClick={() => onChange(urls.filter((_, i) => i !== index))}><StudioIcon name="close" size={13} /></button>
              </div>
            )
          })}
          {imagePreviews && attachments}
        </div>
      )}
      {!imagePreviews && media !== 'video' && attachments}
      {pickerOpen && <AssetPicker anchor={addMedia} kind={media} limit={remaining} attached={inputMedia(value, files, multiple)} accepts={acceptsAsset}
        onSelect={selectAssets} onClose={() => setPickerOpen(false)} />}
      {fileError && <small className="fc-field-error" role="alert">{fileError}</small>}
    </div>
  )

  return (
    <div className="fc-media-field">
      <div className={`fc-dropzone ${dragging ? 'is-dragging' : ''}`}
        onDragOver={(event) => { event.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => { event.preventDefault(); setDragging(false); chooseFiles(Array.from(event.dataTransfer.files)) }}>
        {fileInput}
        {media === 'image' ? <StudioIcon name="frame" size={20} /> : <StudioIcon name="upload" size={19} />}
        <label htmlFor={id}>{title}{required && ' *'}</label>
        <span className="fc-drop-help">{frame ? <>Image or video&apos;s<br />{name === 'start_image_url' ? 'last frame' : 'first frame'}</> : media === 'image' ? 'Upload an image or add a URL' : 'Upload a file or add a URL'}</span>
        <button className="fc-url-toggle" type="button" onClick={() => setShowUrl(!showUrl)} aria-expanded={showUrl} aria-label={`Use URL for ${title.toLowerCase()}`} title="Use a URL"><Link2 size={15} /></button>
      </div>
      {(showUrl || inputValue) && urlInput}
      {attachments}
      {fileError && <small className="fc-field-error" role="alert">{fileError}</small>}
    </div>
  )
}

export function ModelField({ name, field, value, required, onChange, detailed = false, hideLabel = false, createPage = false, promptReferences }: {
  name: string
  field: Schema
  value: unknown
  required: boolean
  onChange: (value: unknown) => void
  detailed?: boolean
  hideLabel?: boolean
  createPage?: boolean
  promptReferences?: PromptReferences
}) {
  const id = useId()
  const title = detailed ? field.title ?? fieldName(name, field) : fieldName(name, field)
  const current = value ?? field.default
  const number = field.type === 'integer' || field.type === 'number'
  const complex = field.type === 'object' || field.type === 'array' || field.anyOf || field.oneOf
  const prompt = name === 'prompt' || name === 'system_prompt'
  const range = number && field.minimum != null && field.maximum != null &&
    field.minimum < field.maximum && (name === 'duration' || createPage)
  const seed = createPage && field.type === 'integer' && name === 'seed'
  const resetNumber = createPage && number && field.default != null
  const props = { id, title: field.description, className: 'fc-control' }

  function randomizeSeed() {
    const min = Math.max(Math.ceil(field.minimum ?? 0), Math.floor(field.exclusiveMinimum ?? -Infinity) + 1)
    const max = Math.min(Math.floor(field.maximum ?? Math.max(min, 2 ** 31 - 1)), Math.ceil(field.exclusiveMaximum ?? Infinity) - 1)
    if (min <= max) onChange(min + Math.floor(Math.random() * (max - min + 1)))
  }

  if (detailed && field['x-fal-ui']?.frozen) return <ApiOnlyField title={title} field={field} required={required} />

  if (createPage && isMedia(name, field)) {
    const items = Array.isArray(current) ? current : [current]
    const urls = items.filter((item): item is string => typeof item === 'string')
    const files = items.filter((item): item is File => item instanceof File)
    const multiple = field.type === 'array' || name.endsWith('_urls')
    return <MediaField name={name} field={field} value={multiple ? urls : urls[0]} files={files} required={required} detailed createPage
      onChange={(next, attachments = files) => onChange(multiple ? [...(Array.isArray(next) ? next : []), ...attachments] : attachments[0] ?? next)} />
  }

  if (createPage && (field.properties || field.items?.properties)) {
    return <StructuredField name={name} field={field} value={current} required={required} onChange={onChange} />
  }

  return (
    <div className={`fc-field ${field.type === 'boolean' ? 'fc-field-toggle' : ''}${name === 'prompt' ? ' fc-prompt-field' : ''}`}>
      {detailed && !hideLabel ? <FieldCaption id={id} title={title} field={field} required={required} /> :
        <label className={hideLabel ? 'fc-visually-hidden' : undefined} htmlFor={id} title={field.description}>
        {title}{required && name !== 'prompt' && !detailed && <span className="fc-required"> *</span>}
      </label>}
      {field.enum ? (
        <StudioSelect id={id} title={field.description} className="fc-select-field"
          value={current == null ? undefined : String(current)} placeholder="Choose…"
          options={field.enum.map((option) => ({ value: String(option), label: option === 'adaptive' ? 'Adaptive' : String(option) }))}
          onChange={(next) => onChange(field.enum?.find((option) => String(option) === next))} />
      ) : field.type === 'boolean' ? (
        <input id={id} title={field.description} className="fc-switch" type="checkbox" role="switch" checked={Boolean(current)}
          onChange={(event) => onChange(event.target.checked)} />
      ) : promptReferences ? (
        <PromptInput {...props} rows={4} required={required} maxLength={field.maxLength} minLength={field.minLength}
          placeholder="Write your prompt here..." value={typeof current === 'string' ? current : ''} onValue={onChange}
          references={promptReferences} />
      ) : prompt || complex ? (
        <textarea {...props} rows={name === 'prompt' ? 4 : 2} required={required} maxLength={field.maxLength} minLength={field.minLength}
          placeholder={name === 'prompt' ? createPage ? 'Write your prompt here...' : 'Describe the motion, camera angle, and mood…' : complex ? 'Enter JSON' : undefined}
          value={typeof current === 'string' ? current : current == null ? '' : JSON.stringify(current)} onChange={(event) => onChange(event.target.value)} />
      ) : detailed && (range || seed || resetNumber) ? (
        <div className={range ? 'fc-range fc-has-slider' : 'fc-range'}>
          {range && <input type="range" aria-label={title + ' slider'} min={field.minimum} max={field.maximum} step={field.type === 'number' ? 'any' : 1}
            value={Number(current === '' ? field.minimum : current ?? field.minimum)} onChange={(event) => onChange(event.target.valueAsNumber)} />}
          <input {...props} type="number" min={field.minimum} max={field.maximum} step={createPage && field.type === 'number' ? 'any' : 1}
            required={createPage && required && field.default == null}
            value={createPage ? String(current ?? '') : Number(current ?? field.minimum)}
            onChange={(event) => onChange(event.target.value === '' ? createPage ? '' : undefined : event.target.valueAsNumber)} />
          {resetNumber && <button type="button" className="fc-icon-button" aria-label={`Reset ${title.toLowerCase()} to default`}
            title={`Reset ${title.toLowerCase()} to default`} disabled={value == null} onClick={() => onChange(undefined)}><StudioIcon name="clear" size={14} /></button>}
          {seed && <button type="button" className="fc-icon-button" aria-label="Randomize seed" title="Randomize seed"
            onClick={randomizeSeed}><RefreshCw size={14} /></button>}
        </div>
      ) : (
        <input {...props} required={required && (createPage ? field.default == null : current == null)}
          type={number ? 'number' : createPage && (name === 'url' || name.endsWith('_url')) ? 'url' : 'text'} value={String(current ?? '')}
          min={field.minimum} max={field.maximum} minLength={createPage ? field.minLength : undefined} maxLength={field.maxLength} pattern={field.pattern} step={field.type === 'integer' ? 1 : 'any'}
          onChange={(event) => onChange(number && event.target.value !== '' ? event.target.valueAsNumber : event.target.value)} />
      )}
      {detailed && name === 'sync_mode' && field.description && <p className="fc-inline-help">{field.description}</p>}
    </div>
  )
}

function StructuredField({ name, field, value, required, onChange }: {
  name: string
  field: Schema
  value: unknown
  required: boolean
  onChange: (value: unknown) => void
}) {
  const itemSchema = field.items ?? field
  const list = field.type === 'array'
  const items: Values[] = list
    ? Array.isArray(value) ? value : required && (field.minItems ?? 0) > 0 ? [{}] : []
    : value && typeof value === 'object' ? [value as Values] : []
  const [rowKeys, setRowKeys] = useState(() => items.map((_, index) => index))
  const nextRowKey = useRef(items.length)
  const title = field.title ?? fieldName(name, field)
  function update(next: Values[]) {
    onChange(list ? next : next[0])
  }

  function addItem() {
    const key = nextRowKey.current++
    setRowKeys([...rowKeys, key])
    update([...items, {}])
  }

  function removeItem(index: number) {
    setRowKeys(rowKeys.filter((_, i) => i !== index))
    update(items.filter((_, i) => i !== index))
  }

  return (
    <fieldset className="fc-structured-field" title={field.description}>
      <legend><FieldCaption title={title} field={field} required={required} /></legend>
      {items.map((item, index) => (
        <div className="fc-structured-item" key={rowKeys[index]}>
          <div className="fc-structured-item-header">
            {list && <span>{name}[{index}]</span>}
            <button type="button" className="fc-icon-button" aria-label={`Remove ${title}${list ? ` item ${index + 1}` : ''}`}
              onClick={() => removeItem(index)}><StudioIcon name="close" size={14} /></button>
          </div>
          {orderedFields(itemSchema).map((key) => (
            <ModelField key={key} name={key} field={itemSchema.properties![key]} value={item[key]}
              required={itemSchema.required?.includes(key) ?? false} detailed createPage
              onChange={(next) => update(items.map((entry, i) => i === index ? { ...entry, [key]: next } : entry))} />
          ))}
        </div>
      ))}
      {(list ? items.length < (field.maxItems ?? Infinity) : items.length === 0) && (
        <button type="button" className="fc-secondary" onClick={addItem}>
          <StudioIcon name="add" size={14} /> {list ? 'Add item' : `Add ${title.toLowerCase()}`}
        </button>
      )}
    </fieldset>
  )
}

function normalizeValue(value: unknown, field: Schema, title: string): unknown {
  if (field.type === 'array') {
    if (!Array.isArray(value)) throw new Error(`${title} needs a JSON array.`)
    if (!value.length) return undefined
    if (field.minItems != null && value.length < field.minItems) throw new Error(`${title} needs at least ${field.minItems} items.`)
    if (field.maxItems != null && value.length > field.maxItems) throw new Error(`${title} allows up to ${field.maxItems} items.`)
    return field.items ? value.map((item) => normalizeValue(item, field.items!, title)) : value
  }
  if (field.properties) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${title} needs a JSON object.`)
    const input = getValues(value as Values, field.properties, true)
    for (const name of field.required ?? []) {
      if (input[name] == null && field.properties[name]?.default == null) {
        throw new Error(`Add ${fieldName(name, field.properties[name] ?? {}).toLowerCase()} for ${title}.`)
      }
    }
    return input
  }
  if (typeof value === 'number' && (field.exclusiveMinimum != null && value <= field.exclusiveMinimum ||
    field.exclusiveMaximum != null && value >= field.exclusiveMaximum)) {
    throw new Error(`${title} must be ${field.exclusiveMinimum != null ? `greater than ${field.exclusiveMinimum}` : `less than ${field.exclusiveMaximum}`}.`)
  }
  return value
}

export function getValues(values: Values, properties: Record<string, Schema>, createPage = false) {
  const input: Values = {}
  for (const [name, raw] of Object.entries(values)) {
    const field = properties[name]
    if (!field || raw === undefined || raw === '' || (createPage && (name === 'enable_safety_checker' || field['x-fal-ui']?.frozen))) continue
    if (isMedia(name, field)) {
      const media = (Array.isArray(raw) ? raw : [raw]).map((item) => item instanceof File ? item : String(item).trim()).filter(Boolean)
      for (const item of media) {
        if (typeof item === 'string' && !previewableMedia(item)) {
          throw new Error(`Enter a valid HTTP(S) URL for ${fieldName(name, field)}.`)
        }
      }
      if (media.length) {
        input[name] = Array.isArray(raw)
          ? createPage ? normalizeValue(media, field, fieldName(name, field)) : media
          : media[0]
      }
    } else {
      let value: unknown = raw
      const title = fieldName(name, field)
      if (typeof raw === 'string' && (field.type === 'array' || field.type === 'object' || field.anyOf || field.oneOf)) {
        try {
          value = JSON.parse(raw)
        } catch {
          throw new Error(`${title} needs valid JSON.`)
        }
      }
      const normalized = createPage ? normalizeValue(value, field, title) : value
      if (normalized !== undefined) input[name] = normalized
    }
  }
  return input
}

export async function uploadInputFiles(input: Values, upload: (file: File) => Promise<string>): Promise<Values> {
  const signedAssets = new Map<string, Promise<string>>()
  async function resolve(value: unknown, name: string): Promise<unknown> {
    if (value instanceof File) return upload(value)
    if (Array.isArray(value)) return Promise.all(value.map((item) => resolve(item, name)))
    if (value && typeof value === 'object') return resolveFields(value as Values)
    if (typeof value === 'string' && isMedia(name)) {
      const key = assetReferenceKey(value)
      if (key) {
        if (!signedAssets.has(key)) signedAssets.set(key, signAssetReference(key))
        return signedAssets.get(key)
      }
    }
    return value
  }

  async function resolveFields(values: Values): Promise<Values> {
    return Object.fromEntries(await Promise.all(Object.entries(values).map(async ([name, value]) => [name, await resolve(value, name)])))
  }
  return resolveFields(input)
}
