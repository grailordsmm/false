'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { StudioIcon } from '@/components/studio/studio-icons'
import type { R2Settings } from '@/lib/r2-settings'

const endpoint = '/api/storage-settings'
const sources = { settings: 'Saved in Settings', environment: 'From environment', none: 'Not configured' }

async function requestStorage(options?: RequestInit) {
  const response = await fetch(endpoint, { ...options, cache: 'no-store' })
  const data = await response.json() as { settings?: R2Settings; error?: string }
  if (!response.ok) throw new Error(data.error || 'Could not update Storage settings.')
  return data
}

function message(issue: unknown) {
  return issue instanceof Error ? issue.message : 'Something went wrong. Try again.'
}

export function StorageSettings() {
  const [settings, setSettings] = useState<R2Settings>()
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const [connection, setConnection] = useState<'untested' | 'testing' | 'connected'>('untested')
  const dialog = useRef<HTMLDialogElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const testing = connection === 'testing'
  const connected = connection === 'connected'

  useEffect(() => {
    const controller = new AbortController()
    void requestStorage({ signal: controller.signal })
      .then(({ settings }) => { if (!controller.signal.aborted) setSettings(settings) })
      .catch((issue) => { if (!controller.signal.aborted) setError(message(issue)) })
    return () => controller.abort()
  }, [attempt])

  async function testConnection() {
    setConnection('testing')
    setError('')
    setStatus('')
    try {
      await requestStorage({ method: 'POST' })
      setConnection('connected')
    } catch (issue) {
      setConnection('untested')
      setError(message(issue))
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setFormError('')
    try {
      const result = await requestStorage({
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(new FormData(event.currentTarget))),
      })
      setSettings(result.settings)
      setConnection('connected')
      setError('')
      setStatus('R2 credentials saved.')
      dialog.current?.close()
    } catch (issue) {
      setFormError(message(issue))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="fc-keys-heading">
        <div><h2>Storage</h2><p>Manage the Cloudflare R2 connection used by Assets.</p></div>
      </div>
      {!settings ? (
        error ? <div className="fc-storage-feedback"><p className="fc-field-error" role="alert">{error}</p><button className="fc-secondary" type="button" onClick={() => { setError(''); setAttempt((value) => value + 1) }}>Try again</button></div> :
          <p role="status">Loading storage settings…</p>
      ) : (
        <section className="fc-key-panel" aria-labelledby="r2-title">
          <div className="fc-storage-heading">
            <h2 id="r2-title">Cloudflare R2</h2>
            <button className="fc-secondary fc-key-add" type="button" disabled={testing} onClick={() => {
              form.current?.reset()
              setFormError('')
              dialog.current?.showModal()
            }}>{settings.configured ? 'Replace keys' : 'Add R2 keys'}</button>
          </div>
          <dl className="fc-storage-details">
            <div><dt>Account ID</dt><dd>{settings.accountId ? <code>{settings.accountId}</code> : '—'}</dd></div>
            <div><dt>Bucket</dt><dd>{settings.bucket ? <code>{settings.bucket}</code> : '—'}</dd></div>
            <div><dt>Folder</dt><dd><code>assets/</code></dd></div>
            <div><dt>Credentials</dt><dd>{settings.configured ? sources[settings.source] : sources.none}</dd></div>
          </dl>
          {(settings.configured || status || error) && <div className="fc-storage-feedback">
            {settings.configured && (
              <button className={`fc-key-add ${connected ? 'fc-primary fc-storage-connected' : 'fc-secondary'}`} type="button" disabled={testing} onClick={testConnection}>
                <span aria-live="polite">{testing ? 'Testing…' : connected ? 'Connected' : 'Test connection'}</span>
              </button>
            )}
            {status && <p role="status">{status}</p>}
            {error && <p className="fc-field-error" role="alert">{error}</p>}
          </div>}
        </section>
      )}

      <dialog className="fc-key-dialog" ref={dialog} aria-labelledby="r2-keys-title" onClose={() => form.current?.reset()} onCancel={(event) => { if (busy) event.preventDefault() }}>
        <form ref={form} onSubmit={save}>
          <div className="fc-key-dialog-heading">
            <h2 id="r2-keys-title">{settings?.configured ? 'Replace R2 keys' : 'Add R2 keys'}</h2>
            <button className="fc-icon-button" aria-label="Close" type="button" disabled={busy} onClick={() => dialog.current?.close()}><StudioIcon name="close" size={14} /></button>
          </div>
          <p className="fc-settings-muted">Use an R2 S3 key with Object Read &amp; Write access to the bucket.</p>
          <fieldset className="fc-key-fields" disabled={busy}>
            <label>Account ID<input className="fc-control" name="accountId" defaultValue={settings?.accountId} readOnly={settings?.targetFixed} required maxLength={32} autoComplete="off" spellCheck={false} /></label>
            <label>Bucket<input className="fc-control" name="bucket" defaultValue={settings?.bucket} readOnly={settings?.targetFixed} required maxLength={63} autoComplete="off" spellCheck={false} /></label>
            <label>Access Key ID<input className="fc-control" name="accessKeyId" type="password" required maxLength={256} autoComplete="off" spellCheck={false} /></label>
            <label>Secret Access Key<input className="fc-control" name="secretAccessKey" type="password" required maxLength={256} autoComplete="off" spellCheck={false} /></label>
          </fieldset>
          {formError && <p className="fc-field-error" role="alert">{formError}</p>}
          <div className="fc-key-dialog-actions">
            <button className="fc-secondary" type="button" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
            <button className="fc-primary" type="submit" disabled={busy}>{busy ? 'Testing and saving…' : 'Save keys'}</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
