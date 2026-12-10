'use client'

import { type ManagedRealtimeSession, wma } from '@fal-ai/client/realtime'
import type { WmaRealtimeSession } from '@fal-ai/client/realtime/wma'
import { useCallback, useEffect, useRef, useState } from 'react'
import { StudioIcon } from './studio-icons'
import { errorMessage, fal } from './runs'
import type { Values } from './model-fields'

const fatalCodes = new Set([
  'configuration_timeout', 'initialization_timeout', 'invalid_initial_image', 'invalid_initial_audio',
  'invalid_initial_script', 'invalid_input', 'balance_unavailable', 'content_policy',
  'generation_timeout', 'generation_failed',
])

export function useLiveSession() {
  const session = useRef<ManagedRealtimeSession<WmaRealtimeSession>>(null)
  const version = useRef(1)
  const revision = useRef(0)
  const [stage, setStage] = useState<'opening' | 'ready'>()
  const [stream, setStream] = useState<MediaStream>()
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')

  const dispose = useCallback(() => {
    revision.current++
    const handle = session.current
    session.current = null
    void handle?.close().catch(() => undefined)
  }, [])

  const stop = useCallback(() => {
    dispose()
    setStage(undefined)
    setStream(undefined)
    setNotice('')
    setProblem('')
  }, [dispose])

  useEffect(() => {
    // Cancel transport even if the component unmounts during negotiation.
    return dispose
  }, [dispose])

  function start(endpoint: string, inputs: Values) {
    if (session.current) return
    const attempt = ++revision.current
    version.current = 1
    setStage('opening')
    setProblem('')
    setNotice('')
    const isCurrent = () => attempt === revision.current
    const fail = (message: string) => {
      if (!isCurrent()) return
      stop()
      setProblem(message)
    }
    try {
      const handle = fal.realtime.open(wma(endpoint), {
        receive: ['video', 'audio'],
        onMedia: (result) => { if (isCurrent()) setStream(result) },
        onState: (state) => {
          if (isCurrent() && state === 'closed') stop()
        },
        onError: (issue) => fail(errorMessage(issue)),
        onData: (raw) => {
          if (!isCurrent() || typeof raw !== 'string') return
          let message: { type?: string; prompt_version?: number; code?: string; error?: string }
          try { message = JSON.parse(raw) } catch { return }
          if (!message || typeof message !== 'object') return
          if (message.type === 'configured' && message.prompt_version === 1) setStage('ready')
          if (message.type === 'stream_exhausted') stop()
          if (message.type === 'error' && message.code && fatalCodes.has(message.code)) {
            fail(message.error ?? 'The live session ended.')
          } else if (message.type === 'error' || message.type === 'prompt_rejected') {
            setProblem(message.error ?? 'fal could not apply the input.')
          } else if (message.type === 'prompt_applied' && message.prompt_version === version.current) {
            setNotice('Direction applied.')
          }
        },
      })
      if (!isCurrent()) { void handle.close().catch(() => undefined); return }
      session.current = handle
      handle.send({ ...inputs, type: 'configure', protocol_version: 1, prompt_version: 1 })
    } catch (issue) {
      fail(errorMessage(issue))
    }
  }

  function direct(prompt: string) {
    if (stage !== 'ready' || !session.current || !prompt.trim()) return
    setProblem('')
    setNotice('Direction sent…')
    session.current.send({ type: 'prompt', prompt: prompt.trim(), prompt_version: ++version.current })
  }

  return { start, stop, direct, stage, stream, notice, problem }
}

export function LivePreview({ live }: { live: ReturnType<typeof useLiveSession> }) {
  const video = useRef<HTMLVideoElement>(null)
  const [direction, setDirection] = useState('')
  const { stream } = live

  useEffect(() => {
    const element = video.current
    if (element) element.srcObject = stream ?? null
  }, [stream])

  return (
    <section className="fc-panel fc-preview">
      <div className="fc-panel-header"><h2>Result</h2></div>
      <div className="fc-screen">
        {stream ? <div className="fc-output-media"><video ref={video} autoPlay muted playsInline controls aria-label="Live video" /></div> :
          <div className="fc-screen-state" role="status">
            <StudioIcon name="video" size={24} />
            <strong>{live.stage ? 'Waiting for live video…' : 'Start a session to see live video'}</strong>
          </div>}
      </div>
      {live.stage === 'ready' && (
        <form className="fc-live-controls" onSubmit={(event) => { event.preventDefault(); live.direct(direction); setDirection('') }}>
          <label htmlFor="live-direction">Direction</label>
          <textarea id="live-direction" rows={2} className="fc-control" maxLength={50000} value={direction} onChange={(event) => setDirection(event.target.value)} />
          <button type="submit" className="fc-secondary" disabled={!direction.trim()}>Send direction</button>
          {live.notice && <span role="status">{live.notice}</span>}
        </form>
      )}
    </section>
  )
}
