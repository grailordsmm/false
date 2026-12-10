/* eslint-disable @next/next/no-img-element */
'use client'

import { useEffect, useState } from 'react'
import { catalogBrand } from '@/app/models/catalog-logos'
import { categoryName, type CatalogPage, type Model } from '@/lib/fal-catalog'
import { readApi } from './catalog'
import { StudioSelect } from './studio-select'

function ProviderIcon({ namespace }: { namespace: string }) {
  const brand = catalogBrand(namespace)
  const [failed, setFailed] = useState(false)
  return (
    <span className="fc-provider-logo" aria-hidden="true">
      {brand && !failed ? <img src={brand.logo} alt="" onError={() => setFailed(true)} /> : namespace.charAt(0).toUpperCase()}
    </span>
  )
}

export function ModelBreadcrumb({ endpoint, model, modes, onChange }: {
  endpoint: string
  model?: Model
  modes?: Model[]
  onChange: (id: string, model?: Model) => void
}) {
  const [namespace, slug, ...path] = endpoint.split('/')
  const [results, setResults] = useState<{ namespace: string; models?: Model[]; error?: string }>()
  const [attempt, setAttempt] = useState(0)
  const provider = results?.namespace === namespace ? results : undefined

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ namespace, media: '1', options: '1' })
    void readApi<CatalogPage>('/api/models?' + params, controller.signal)
      .then(({ models }) => {
        if (!controller.signal.aborted) setResults({ namespace, models })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResults({ namespace, error: error instanceof Error ? error.message : 'Could not load models.' })
      })
    return () => controller.abort()
  }, [namespace, attempt])

  const models = provider?.models ?? []
  const saved = models.find(({ id }) => id === endpoint)
  const selected = model?.id === endpoint ? model : saved
  const family = namespace + '/' + slug
  const group = selected?.group ?? saved?.group
  const variants = group
    ? models.filter(({ id, group: sibling }) => sibling?.key === group.key && (id === family || id.startsWith(family + '/')))
    : []
  const modelOptions = [...new Set([...models.map(({ id }) => id), endpoint])]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((id) => ({ value: id, label: id.slice(namespace.length + 1) }))
  const activeVariant = path.at(-1) ?? (group?.label || selected?.category || '').toLowerCase().replaceAll(' ', '-')
  const variantOptions = modes ? modes.map(({ id, category, group }) => ({
    value: id, label: group?.label || categoryName(category || id.split('/').at(-1) || id),
  })) : [
    ...variants.filter(({ id }) => id !== endpoint).map(({ id, category, group }) => ({
      value: id, label: group?.label || categoryName(id.split('/').at(-1) ?? category),
    })),
    { value: endpoint, label: group?.label || categoryName(activeVariant) },
  ].sort((a, b) => Number(b.value === family) - Number(a.value === family) || a.label.localeCompare(b.label))

  function select(id: string) {
    onChange(id, modes?.find((entry) => entry.id === id) ?? models.find((entry) => entry.id === id))
  }

  return (
    <div className="fc-endpoint" aria-label="Model endpoint">
      <ProviderIcon key={namespace} namespace={namespace} />
      <span className="fc-endpoint-namespace">{namespace}</span>
      {slug && <>
        <i aria-hidden="true">/</i>
        <StudioSelect className="fc-endpoint-trigger" menuClassName="fc-endpoint-menu" menuAlign="start"
          label={`Models from ${namespace}: ${slug}`} triggerText={slug} value={endpoint} options={modelOptions}
          onChange={select} disabled={!provider?.models} />
      </>}
      {path.slice(0, -1).map((segment, index) => (
        <span className="fc-endpoint-segment" key={index}><i aria-hidden="true">/</i>{segment}</span>
      ))}
      {activeVariant && (path.length > 0 || variantOptions.length > 1) && <>
        <i aria-hidden="true">/</i>
        {variantOptions.length > 1 ? <StudioSelect className="fc-endpoint-trigger" menuClassName="fc-endpoint-menu"
          menuAlign="start" label={`Model variant: ${activeVariant}`} triggerText={activeVariant} value={endpoint}
          options={variantOptions} onChange={select} /> : <span>{activeVariant}</span>}
      </>}
      {provider?.error && <button className="fc-secondary fc-small" type="button" title={provider.error} onClick={() => {
        setResults(undefined)
        setAttempt((value) => value + 1)
      }}>Retry models</button>}
    </div>
  )
}
