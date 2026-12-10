'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps } from 'react'
import { readLibrary, subscribeToAssets, type Library } from '@/lib/asset-library'
import type { GatewayMedia } from '@/lib/video-gateway'
import { entityReferences } from './prompt-references'

type Choice = { id: string; label: string; detail: string; insert: string; disabled?: boolean }
type EntityField = {
  current: (string | File)[]
  limit: number
  gateway?: GatewayMedia
  onAttach: (links: string[], files: File[]) => void
}
export type PromptReferences = { inputs: Choice[]; entities?: EntityField }
type Trigger = { kind: '#' | '@'; start: number; end: number; query: string }

function findTrigger(value: string, cursor: number): Trigger | undefined {
  const match = /(?:^|[\s([{])([#@])([\p{L}\p{N}_ -]{0,48})$/u.exec(value.slice(0, cursor))
  if (!match || match[2].startsWith(' ')) return undefined
  return { kind: match[1] as Trigger['kind'], start: cursor - match[2].length - 1, end: cursor, query: match[2].toLowerCase().trim() }
}

function renumberImages(text: string, positions?: number[]) {
  return positions?.some((index, i) => index !== i + 1)
    ? text.replace(/\bImage (\d+)\b/gi, (original, value) => {
      const index = positions[Number(value) - 1]
      return index && index !== Number(value) ? original.replace(/\d+$/, String(index)) : original
    })
    : text
}

export function PromptInput({ value, onValue, references, ...props }: Omit<ComponentProps<'textarea'>, 'value' | 'onChange'> & {
  value: string
  onValue: (value: string) => void
  references: PromptReferences
}) {
  const textarea = useRef<HTMLTextAreaElement>(null)
  const listId = useId()
  const helpId = useId()
  const pendingCursor = useRef<number>(null)
  const [trigger, setTrigger] = useState<Trigger>()
  const [active, setActive] = useState(0)
  const [library, setLibrary] = useState<Library | null>()
  const entityOpen = trigger?.kind === '@' && Boolean(references.entities)

  useEffect(() => {
    if (!entityOpen) return
    let live = true
    function refresh() {
      void readLibrary().then((next) => { if (live) setLibrary(next) }, () => { if (live) setLibrary(null) })
    }
    refresh()
    const unsubscribe = subscribeToAssets(refresh)
    return () => { live = false; unsubscribe() }
  }, [entityOpen])

  useLayoutEffect(() => {
    const cursor = pendingCursor.current
    if (cursor === null) return
    pendingCursor.current = null
    textarea.current?.focus()
    textarea.current?.setSelectionRange(cursor, cursor)
  })

  const entities = entityOpen && library && references.entities
    ? entityReferences(library, references.entities.current, references.entities.limit, references.entities.gateway)
    : []
  const choices = !trigger ? [] : (trigger.kind === '#' ? references.inputs : entities).filter(({ label, detail }) =>
    `${label} ${detail}`.toLowerCase().includes(trigger.query)).slice(0, 10)
  const selectable = choices.filter((choice) => !choice.disabled)
  const focused = selectable.length ? selectable[active % selectable.length] : undefined
  const empty = trigger?.kind === '#' ? references.inputs.length ? 'No matching inputs.' : 'Add reference media to see inputs here.' :
    library === undefined ? 'Loading entities…' : library === null ? 'Could not load entities.' :
      'No matching entities. Create one in Assets.'

  function updateTrigger(prompt: string, cursor: number) {
    const next = findTrigger(prompt, cursor)
    setTrigger(next?.kind === '@' && !references.entities ? undefined : next)
    setActive(0)
  }

  function choose(choice: Choice) {
    if (!trigger || choice.disabled) return
    const entity = trigger.kind === '@' ? entities.find(({ id }) => id === choice.id) : undefined
    const prefix = renumberImages(value.slice(0, trigger.start), entity?.renumber)
    const suffix = renumberImages(value.slice(trigger.end), entity?.renumber)
    const separator = !suffix || /^[\p{L}\p{N}]/u.test(suffix) ? ' ' : ''
    const insert = prefix + choice.insert + separator
    const next = insert + suffix
    if (props.maxLength != null && next.length > props.maxLength) return
    if (entity) references.entities?.onAttach(entity.links, entity.files)
    pendingCursor.current = insert.length
    onValue(next)
    setTrigger(undefined)
  }

  function open(kind: Trigger['kind']) {
    const start = textarea.current?.selectionStart ?? value.length
    const end = textarea.current?.selectionEnd ?? start
    const prefix = value.slice(0, start)
    const leading = prefix && !/[\s([{]$/.test(prefix) ? ' ' : ''
    const cursor = start + leading.length + 1
    const next = prefix + leading + kind + value.slice(end)
    if (props.maxLength != null && next.length > props.maxLength) return
    pendingCursor.current = cursor
    onValue(next)
    updateTrigger(next, cursor)
  }

  return <>
    <div className="fc-prompt-editor">
      <textarea {...props} ref={textarea} value={value} aria-describedby={helpId}
        aria-controls={trigger ? listId : undefined} aria-autocomplete="list"
        aria-activedescendant={focused ? `${listId}-${focused.id}` : undefined}
        onChange={(event) => {
          onValue(event.currentTarget.value)
          updateTrigger(event.currentTarget.value, event.currentTarget.selectionStart)
        }}
        onClick={(event) => { if (trigger) updateTrigger(event.currentTarget.value, event.currentTarget.selectionStart) }}
        onBlur={() => setTrigger(undefined)}
        onKeyDown={(event) => {
          if (!trigger || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
          if (event.key === 'Escape') { event.preventDefault(); setTrigger(undefined); return }
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Home' || event.key === 'End') setTrigger(undefined)
          if (!focused) return
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            const index = (active + (event.key === 'ArrowDown' ? 1 : selectable.length - 1)) % selectable.length
            setActive(index)
            document.getElementById(`${listId}-${selectable[index].id}`)?.scrollIntoView({ block: 'nearest' })
          } else if (event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey)) {
            event.preventDefault()
            choose(focused)
          }
        }} />
      {trigger && <div className="fc-prompt-suggestions">
        <div id={listId} className="fc-prompt-options" role="listbox" aria-label={trigger.kind === '#' ? 'Reference inputs' : 'Reference entities'}>
          {choices.map((choice) => <div key={choice.id} id={`${listId}-${choice.id}`} role="option"
            aria-selected={choice === focused} aria-disabled={choice.disabled}
            onMouseDown={(event) => event.preventDefault()} onClick={() => choose(choice)}>
            <strong>{choice.label}</strong><small>{choice.detail}</small>
          </div>)}
        </div>
        {!choices.length && <p role="status">{empty}</p>}
      </div>}
    </div>
    <p className="fc-prompt-help" id={helpId}>Type <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => open('#')} aria-label="Reference an input"><kbd>#</kbd></button> to reference inputs{references.entities ? <>
      . <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => open('@')} aria-label="Reference an entity"><kbd>@</kbd></button> to reference entities
    </> : null}.</p>
  </>
}
