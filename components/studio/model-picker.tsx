/* eslint-disable @next/next/no-img-element */
'use client'

import * as Popover from '@radix-ui/react-popover'
import { Command } from 'cmdk'
import { useState } from 'react'
import { CapabilityIcon, type CapabilityMedium } from '@/app/models/catalog-icons'
import { catalogBrand } from '@/app/models/catalog-logos'
import { categoryName, type Model } from '@/lib/fal-catalog'
import { isMediaCategory } from '@/lib/model-catalog'
import { ModelIcon } from './catalog'
import { StudioIcon } from './studio-icons'
import { StudioSelect } from './studio-select'
import { mergeModels, useModelSearch } from './use-model-search'

function providerName(namespace: string) {
  return namespace === 'bytedance' ? 'ByteDance' : catalogBrand(namespace)?.name ?? categoryName(namespace)
}

export function PickerIcon({ model }: { model: Pick<Model, 'id' | 'category'> }) {
  const provider = model.id.split('/')[0]
  const logo = catalogBrand(provider)?.logo
  return (
    <span className="fc-picker-icon" data-provider={provider} aria-hidden="true">
      <ModelIcon category={model.category} size={16} />
      {logo && <img key={logo} src={logo} alt="" onError={(event) => { event.currentTarget.hidden = true }} />}
    </span>
  )
}

function ModelOptions({ selected, featured, providers = [], mediaOnly = false, onSelect }: {
  selected?: Model
  featured: Model[]
  providers?: string[]
  mediaOnly?: boolean
  onSelect: (model: Model) => void
}) {
  const [query, setQuery] = useState('')
  const [namespace, setNamespace] = useState('')
  const term = query.trim()
  const shouldSearch = Boolean(term || namespace || (mediaOnly && !featured.length))
  const { current, loadMore, loadingMore, moreError, resetPagination, retry } = useModelSearch(term, shouldSearch, { namespace, mediaOnly })

  function changeQuery(value: string) {
    setQuery(value)
    if (value.trim() !== term) resetPagination()
  }

  const suggestions = mergeModels(featured, selected ? [selected] : [])
  const matches = suggestions.filter((model) => {
    if (namespace && !model.id.startsWith(namespace + '/')) return false
    const text = (model.name + ' ' + model.id).toLowerCase()
    return term.toLowerCase().split(/\s+/).every((word) => text.includes(word))
  })
  const models = shouldSearch ? mergeModels(matches, current?.page?.models ?? []) : matches
  const nameCounts = new Map<string, number>()
  for (const { name } of models) nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1)
  const providerOptions = providers.map((value) => ({ value, label: providerName(value) }))
    .sort((left, right) => left.label.localeCompare(right.label))

  return (
    <Command className="fc-model-options" label="Model picker" defaultValue={selected?.id} shouldFilter={false}>
      <div className="fc-model-search">
        <StudioIcon name="search" size={16} />
        <Command.Input aria-label="Search models" placeholder="Search models…" value={query} onValueChange={changeQuery} />
      </div>
      {mediaOnly && <StudioSelect className="fc-select-field fc-model-provider-filter" label="Provider"
        menuClassName="fc-model-provider-menu" menuAlign="start" value={namespace}
        options={[{ value: '', label: 'All providers' }, ...providerOptions]}
        onChange={(value) => { setNamespace(value); resetPagination() }} />}
      <Command.List className="fc-model-options-list" label="Models" aria-busy={shouldSearch && !current}>
        {models.map((model) => {
          const isCurrent = model.id === selected?.id
          const media = isMediaCategory(model.category)
            ? model.category.split('-to-') as [CapabilityMedium, CapabilityMedium]
            : undefined
          const capability = media?.map(categoryName).join('-to-') || categoryName(model.category)
          const variant = (nameCounts.get(model.name) ?? 0) > 1 ? model.group?.label.replaceAll(' to ', '-to-') : undefined
          const label = variant || capability
          const description = model.description || model.id
          return (
            <Command.Item className="fc-model-option" key={model.id} value={model.id} data-current={isCurrent}
              aria-label={[model.name, label, model.id].filter(Boolean).join(' — ')} title={description} onSelect={() => onSelect(model)}>
              <PickerIcon model={model} />
              <span className="fc-model-option-info">
                <span className="fc-model-option-title">
                  <strong>{model.name}</strong>
                  {label && <span className="fc-model-capability" data-output={media?.[1]}>
                    {media && <CapabilityIcon medium={media[0]} />}
                    {label}
                    {media && <CapabilityIcon medium={media[1]} />}
                  </span>}
                </span>
                <small>{description}</small>
              </span>
              {isCurrent && <StudioIcon name="check" size={14} />}
            </Command.Item>
          )
        })}
        {shouldSearch && !current && <p className="fc-model-search-state" role="status">Searching models…</p>}
        {current?.page && models.length === 0 && <p className="fc-model-search-state" role="status">No matching models.</p>}
      </Command.List>
      {current?.error && <div className="fc-model-search-state">
        <p role="alert">{current.error}</p>
        <button className="fc-secondary fc-small" type="button" onClick={retry}>Try again</button>
      </div>}
      {current?.page?.nextCursor && <div className="fc-model-search-state">
        {moreError && <p role="alert">{moreError}</p>}
        <button className="fc-secondary fc-small" type="button" disabled={loadingMore} onClick={loadMore}>{loadingMore ? 'Loading…' : 'Load more models'}</button>
      </div>}
    </Command>
  )
}

export function ModelPicker({ value, model, suggestions = [], providers = [], open, onOpenChange, onChange }: {
  value?: string
  model?: Model
  suggestions?: Model[]
  providers?: string[]
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onChange: (model: Model) => void
}) {
  const [localOpen, setLocalOpen] = useState(false)
  const setOpen = onOpenChange ?? setLocalOpen
  const selected = value ? model ?? {
    id: value, name: value, description: '', category: '',
  } : undefined
  const displayName = selected?.name ?? 'Select model'
  const provider = selected?.id.split('/')[0]

  return (
    <div className={`fc-model-dropdown${selected ? '' : ' fc-model-dropdown-empty'}`}>
      <Popover.Root open={open ?? localOpen} onOpenChange={setOpen}>
        <Popover.Trigger className="fc-model-picker" type="button" aria-label={selected ? `Model: ${displayName}` : undefined}>
          {selected ? <PickerIcon model={selected} /> :
            <span className="fc-picker-icon"><StudioIcon name="models" size={15} /></span>}
          <strong>{displayName}</strong>
          {provider && <small>{providerName(provider)}</small>}
          <StudioIcon name="down" size={14} />
        </Popover.Trigger>
        <Popover.Content className="fc-model-popup" align="start" sideOffset={8} collisionPadding={8} aria-label="Choose a model">
          <ModelOptions selected={selected} featured={suggestions} providers={providers} mediaOnly={!selected} onSelect={(entry) => {
            setOpen(false)
            onChange(entry)
          }} />
        </Popover.Content>
      </Popover.Root>
    </div>
  )
}
