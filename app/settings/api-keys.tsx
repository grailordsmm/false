'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { Trash2 } from 'lucide-react'
import { StudioIcon } from '@/components/studio/studio-icons'
import { StudioSelect } from '@/components/studio/studio-select'
import { providers, type ProviderKey } from '@/lib/provider-keys'

const endpoint = '/api/provider-keys'
const providerOptions = Object.entries(providers).map(([value, label]) => ({ value, label }))

async function callKeys<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...options, cache: 'no-store' })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Could not update your API keys.')
  return data as T
}

function issueMessage(issue: unknown) {
  return issue instanceof Error ? issue.message : 'Something went wrong. Try again.'
}

function gatewayName(key: ProviderKey) {
  return key.provider === 'other' ? key.gateway : providers[key.provider]
}

function keyLabel(key: ProviderKey) {
  return key.name || `${gatewayName(key)} key`
}

export function ApiKeys() {
  const router = useRouter()
  const [keys, setKeys] = useState<ProviderKey[]>()
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [gateway, setGateway] = useState('fal')
  const [pendingDelete, setPendingDelete] = useState<ProviderKey>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const working = useRef(false)
  const addDialog = useRef<HTMLDialogElement>(null)
  const removeDialog = useRef<HTMLDialogElement>(null)
  const addForm = useRef<HTMLFormElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    void callKeys<{ keys: ProviderKey[] }>(endpoint, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setKeys(data.keys) })
      .catch((issue) => { if (!controller.signal.aborted) setLoadError(issueMessage(issue)) })
    return () => controller.abort()
  }, [attempt])

  function openAdd() {
    addForm.current?.reset()
    setGateway('fal')
    setError('')
    addDialog.current?.showModal()
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (working.current) return
    working.current = true
    setBusy(true)
    setError('')
    try {
      const form = event.currentTarget
      const { key } = await callKeys<{ key: ProviderKey }>(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      })
      form.reset()
      addDialog.current?.close()
      setLoadError('')
      setKeys((saved) => [key, ...(saved ?? [])])
      setAttempt((value) => value + 1)
      router.refresh()
    } catch (issue) {
      setError(issueMessage(issue))
    } finally {
      working.current = false
      setBusy(false)
    }
  }

  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!pendingDelete || working.current) return
    working.current = true
    setBusy(true)
    setError('')
    try {
      await callKeys(endpoint + '?id=' + encodeURIComponent(pendingDelete.id), { method: 'DELETE' })
      setKeys((saved) => saved?.filter((key) => key.id !== pendingDelete.id))
      removeDialog.current?.close()
      setPendingDelete(undefined)
      setAttempt((value) => value + 1)
      router.refresh()
    } catch (issue) {
      setError(issueMessage(issue))
    } finally {
      working.current = false
      setBusy(false)
    }
  }

  const addButton = <button className="fc-secondary fc-key-add" type="button" onClick={openAdd}><StudioIcon name="add" size={14} /> Add key</button>

  return (
    <>
      <div className="fc-keys-heading">
        <div><h2>API Keys</h2><p>Add and manage API keys from fal.ai and other AI gateways.</p></div>
        {addButton}
      </div>
      <div className="fc-key-panel">
        <table className="fc-key-table" aria-label="Saved API keys">
          <thead><tr><th scope="col">Name</th><th scope="col">Key ID</th><th scope="col">Provider</th></tr></thead>
          <tbody>
            {keys?.map((key) => <tr key={key.id}>
              <td><strong>{keyLabel(key)}</strong></td>
              <td><code title={key.id}>{key.id.slice(0, 8)}</code></td>
              <td>
                <div className="fc-key-provider"><span>{gatewayName(key)}</span><button type="button" className="fc-icon-button" title="Remove API key" aria-label={`Remove ${keyLabel(key)}`} onClick={() => {
                  setPendingDelete(key)
                  setError('')
                  removeDialog.current?.showModal()
                }}><Trash2 size={14} /></button></div>
              </td>
            </tr>)}
            {!keys?.length && <tr><td colSpan={3}>
              <div className="fc-key-empty">
                {loadError ? <>
                  <p role="alert">{loadError}</p>
                  <button className="fc-secondary" type="button" onClick={() => { setLoadError(''); setAttempt((value) => value + 1) }}>Try again</button>
                </> : !keys ? <p role="status">Loading API keys…</p> : <>
                  <span className="fc-key-empty-icon"><StudioIcon name="key" size={17} /></span>
                  <h2>No API keys</h2>
                  <p>Add a key to get started.</p>
                  {addButton}
                </>}
              </div>
            </td></tr>}
          </tbody>
        </table>
      </div>

      <dialog className="fc-key-dialog" ref={addDialog} aria-labelledby="add-key-title" onClose={() => addForm.current?.reset()} onCancel={(event) => { if (busy) event.preventDefault() }}>
        <form ref={addForm} onSubmit={save}>
          <div className="fc-key-dialog-heading"><h2 id="add-key-title">Add API key</h2><button className="fc-icon-button" aria-label="Close" type="button" disabled={busy} onClick={() => addDialog.current?.close()}><StudioIcon name="close" size={14} /></button></div>
          <fieldset className="fc-key-fields" disabled={busy}>
            <label>Name<input className="fc-control" name="name" required maxLength={100} /></label>
            <div className="fc-key-field">
              <label htmlFor="key-provider">Provider</label>
              <StudioSelect id="key-provider" value={gateway} options={providerOptions} onChange={setGateway} disabled={busy} />
              <input type="hidden" name="provider" value={gateway} />
            </div>
            {gateway === 'other' && <label>Gateway name<input className="fc-control" name="gateway" required maxLength={80} /></label>}
            <label>API key<input className="fc-control" name="secret" type="password" autoComplete="off" spellCheck={false} required maxLength={2048} placeholder="Paste an existing API key" /></label>
          </fieldset>
          {error && <p className="fc-field-error" role="alert">{error}</p>}
          <div className="fc-key-dialog-actions"><button className="fc-secondary" type="button" disabled={busy} onClick={() => addDialog.current?.close()}>Cancel</button><button className="fc-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Add key'}</button></div>
        </form>
      </dialog>
      <dialog className="fc-key-dialog" ref={removeDialog} aria-labelledby="remove-key-title" onCancel={(event) => { if (busy) event.preventDefault() }}>
        <form onSubmit={remove}>
          <h2 id="remove-key-title">Remove API key</h2>
          <p>{pendingDelete && `Remove ${keyLabel(pendingDelete)} from this local app?`}</p>
          {error && <p className="fc-field-error" role="alert">{error}</p>}
          <div className="fc-key-dialog-actions"><button className="fc-secondary" type="button" disabled={busy} onClick={() => removeDialog.current?.close()}>Cancel</button><button className="fc-primary" type="submit" disabled={busy}>{busy ? 'Removing…' : 'Remove key'}</button></div>
        </form>
      </dialog>
    </>
  )
}
