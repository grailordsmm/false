'use client'

import { createFalClient } from '@fal-ai/client'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { saveGeneratedAssets, syncAssetFiles } from '@/lib/asset-library'
import type { GatewayStatus, VideoGateway } from '@/lib/video-gateway'

export const fal = createFalClient({ proxyUrl: '/api/proxy' })

export type Run = {
  id: string
  endpoint: string
  model: string
  gateway?: VideoGateway
  prompt: string
  started: string
  status: 'Queued' | 'Generating' | 'Completed' | 'Failed' | 'Check status'
  note?: string
  data?: unknown
}

const key = 'false.runs.v1'
const legacyKey = 'framecraft.runs.v1'
let memory: string | undefined

function getSnapshot() {
  try {
    return memory ?? localStorage.getItem(key) ?? localStorage.getItem(legacyKey) ?? '[]'
  } catch {
    return memory ?? '[]'
  }
}

function subscribe(listener: () => void) {
  window.addEventListener(key, listener)
  window.addEventListener('storage', listener)
  return () => {
    window.removeEventListener(key, listener)
    window.removeEventListener('storage', listener)
  }
}

function parseRuns(value: string): Run[] {
  try {
    const runs = JSON.parse(value)
    return Array.isArray(runs) ? runs : []
  } catch {
    return []
  }
}

export function readSavedRuns() {
  return parseRuns(getSnapshot())
}

export function saveRun(run: Run) {
  const runs = parseRuns(getSnapshot())
  const next = [run, ...runs.filter((entry) => entry.id !== run.id)]
    .sort((left, right) => right.started.localeCompare(left.started))
    .slice(0, 30)
  const snapshot = JSON.stringify(next)
  try {
    localStorage.setItem(key, snapshot)
    memory = undefined
  } catch {
    memory = snapshot
  }
  window.dispatchEvent(new Event(key))
  if (run.status === 'Completed') {
    void saveGeneratedAssets([run]).then(() => syncAssetFiles(run.id)).catch(() => { /* Assets can retry from saved run history. */ })
  }
}

export function errorMessage(error: unknown) {
  if (error && typeof error === 'object' && 'body' in error) {
    const body = error.body
    if (body && typeof body === 'object' && 'detail' in body) {
      if (typeof body.detail === 'string') return body.detail
      if (Array.isArray(body.detail)) {
        return body.detail.map((issue) => issue.msg).filter(Boolean).join(' ') || 'Check the model inputs.'
      }
    }
  }
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}

async function gatewayResponse<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.error || 'The video gateway request failed.')
  return data as T
}

export async function submitGatewayRun(endpoint: string, gateway: VideoGateway, input: Record<string, unknown>) {
  const response = await fetch('/api/video-runs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint, gateway, input }),
  })
  return (await gatewayResponse<{ id: string }>(response)).id
}

function waitForStatus(signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) { resolve(); return }
    const timer = window.setTimeout(finish, 5000)
    signal.addEventListener('abort', finish, { once: true })
    function finish() {
      window.clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      resolve()
    }
  })
}

async function pollGateway(run: Run, signal: AbortSignal) {
  let status = run.status
  while (!signal.aborted) {
    const response = await fetch(`/api/video-runs/${encodeURIComponent(run.id)}`, { cache: 'no-store', signal })
    const update = await gatewayResponse<GatewayStatus>(response)
    if (signal.aborted) return
    if (update.status !== status) saveRun({ ...run, ...update, note: update.note })
    if (update.status === 'Completed' || update.status === 'Failed') return
    status = update.status
    await waitForStatus(signal)
  }
}

export function useRuns(configured: boolean) {
  const value = useSyncExternalStore(subscribe, getSnapshot, () => '[]')
  const controllers = useRef(new Map<string, AbortController>())

  useEffect(() => {
    const active = controllers.current
    return () => {
      active.forEach((controller) => controller.abort())
      active.clear()
    }
  }, [])

  useEffect(() => {
    const active = controllers.current
    for (const run of parseRuns(value)) {
      if ((!run.gateway && !configured) || active.has(run.id) || !['Queued', 'Generating'].includes(run.status)) continue
      const controller = new AbortController()
      active.set(run.id, controller)
      let latest = run
      let finished = false
      void (async () => {
        try {
          if (run.gateway) {
            await pollGateway(run, controller.signal)
            return
          }
          await fal.queue.subscribeToStatus(run.endpoint, {
            requestId: run.id,
            abortSignal: controller.signal,
            pollInterval: 2500,
            onQueueUpdate(update) {
              if (update.status === 'IN_PROGRESS' && latest.status !== 'Generating') {
                latest = { ...run, status: 'Generating' }
                saveRun(latest)
              }
            },
          })
          finished = true
          const result = await fal.queue.result(run.endpoint, { requestId: run.id, abortSignal: controller.signal })
          saveRun({ ...latest, status: 'Completed', data: result.data })
        } catch (error) {
          if (!controller.signal.aborted) {
            const status = error && typeof error === 'object' && 'status' in error ? error.status : undefined
            const rejected = typeof status === 'number' && status >= 400 && status < 500 && status !== 429
            saveRun({ ...latest, status: finished && rejected ? 'Failed' : 'Check status', note: errorMessage(error) })
          }
        } finally {
          if (active.get(run.id) === controller) active.delete(run.id)
        }
      })()
    }
  }, [value, configured])

  return parseRuns(value)
}
