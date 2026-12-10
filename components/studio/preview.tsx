/* eslint-disable @next/next/no-img-element */
'use client'

import { useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { mediaFrom } from '@/lib/media-output'
import { StudioIcon } from './studio-icons'
import { StudioSelect } from './studio-select'
import type { Run } from './runs'

export function Preview({ run, exampleOutput, exampleReferences, showFormatPicker, onCheck }: {
  run?: Run
  exampleOutput?: unknown
  exampleReferences: Record<string, unknown>
  showFormatPicker: boolean
  onCheck: (run: Run) => void
}) {
  const [mode, setMode] = useState<'preview' | 'json'>('preview')
  const result = run ? run.data : exampleOutput
  const resultMedia = mediaFrom(result).filter(({ type }) => type !== 'model')
  const references = !run && !resultMedia.length ? mediaFrom(exampleReferences).filter(({ type }) => type !== 'model') : []
  const showingReferences = references.length > 0
  const data = showingReferences ? exampleReferences : result
  const showingExample = !run && data != null
  const media = showingReferences ? references : resultMedia
  const outputs = media.filter((item, i) => media.findIndex((entry) => entry.url === item.url) === i)
  const active = run?.status === 'Queued' || run?.status === 'Generating'
  const canShowJson = data != null
  const showingJson = showFormatPicker && canShowJson && mode === 'json'
  const output = outputs[0]?.url

  return (
    <section className="fc-panel fc-preview">
      <div className="fc-panel-header">
        <h2>Result</h2>
        {showFormatPicker && <StudioSelect className="fc-select-ghost" label="Result format" value={showingJson ? 'json' : 'preview'}
          icon={<StudioIcon name="image" size={14} />}
          options={canShowJson ? [{ value: 'preview', label: 'Preview' }, { value: 'json', label: 'JSON' }] : [{ value: 'preview', label: 'Preview' }]}
          onChange={(next) => setMode(next === 'json' ? 'json' : 'preview')} />}
      </div>
      <div className="fc-screen">
        {!run && !showingExample ? (
          <div className="fc-screen-state">
            <span className="fc-empty-preview-icon"><StudioIcon name="video" size={24} /></span>
            <strong>Your result will appear here</strong>
            <span>Generate from the input panel or select a run from history.</span>
          </div>
        ) : run && active ? (
          <div className="fc-screen-state" role="status"><LoaderCircle className="fc-spin" size={24} /><strong>{run.status}…</strong><span>{run.model}</span></div>
        ) : run && run.status !== 'Completed' ? (
          <div className="fc-screen-state"><StudioIcon name="video" size={26} /><strong>{run.status}</strong><span>{run.note}</span>
            {run.status === 'Check status' && <button className="fc-secondary" type="button" onClick={() => onCheck(run)}>Check again</button>}
          </div>
        ) : showingJson || !outputs.length ? (
          <pre className="fc-json-output">{JSON.stringify(data, null, 2) || 'No response data.'}</pre>
        ) : (
          <div className="fc-output-media">
            {outputs.map((media) => media.type === 'video' ? <video key={media.url} src={media.url} controls playsInline preload="metadata" aria-label={showingExample ? 'fal.ai example video' : undefined} /> :
              media.type === 'image' ? <img key={media.url} src={media.url} alt={showingExample ? 'fal.ai example image' : run?.prompt || 'Generated output'} /> :
                <audio key={media.url} src={media.url} controls preload="metadata" aria-label={showingExample ? 'fal.ai example audio' : undefined} />)}
          </div>
        )}
      </div>
      {output && <div className="fc-preview-footer">
        <a className="fc-secondary" title="Download" aria-label="Download" href={output} target="_blank" rel="noreferrer" download><StudioIcon name="download" size={15} /></a>
      </div>}
    </section>
  )
}
