'use client'

import { useMemo, useSyncExternalStore } from 'react'
import { isAllowedFalEndpoint } from '@/lib/fal-catalog'

const storageKey = 'false.catalog-favorites'
const legacyStorageKey = 'fal-catalog-favorites'
let sessionFavorites: string | undefined

function readFavorites() {
  if (sessionFavorites !== undefined) return sessionFavorites
  try { return window.localStorage.getItem(storageKey) ?? window.localStorage.getItem(legacyStorageKey) ?? '[]' }
  catch { return '[]' }
}

function parseFavorites(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && isAllowedFalEndpoint(id)) : []
  } catch {
    return []
  }
}

function subscribe(listener: () => void) {
  window.addEventListener('storage', listener)
  window.addEventListener(storageKey, listener)
  return () => {
    window.removeEventListener('storage', listener)
    window.removeEventListener(storageKey, listener)
  }
}

function toggleFavorite(id: string) {
  const ids = new Set(parseFavorites(readFavorites()))
  if (ids.has(id)) ids.delete(id)
  else ids.add(id)
  const next = JSON.stringify([...ids])
  try {
    window.localStorage.setItem(storageKey, next)
    sessionFavorites = undefined
  } catch {
    sessionFavorites = next
  }
  window.dispatchEvent(new Event(storageKey))
}

export function useCatalogFavorites() {
  const raw = useSyncExternalStore(subscribe, readFavorites, () => '[]')
  const favorites = useMemo(() => new Set(parseFavorites(raw)), [raw])
  return { favorites, toggleFavorite }
}
