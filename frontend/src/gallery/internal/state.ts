import type { GalleryItem } from '../types'
import { openBackend, resetMemoryBackend, type GalleryBackend } from './backend'

/** The live cache and subscriber list. Kept apart from store.ts so tests can reset it. */
export const state = {
  cache: new Map<string, GalleryItem>(),
  backend: null as GalleryBackend | null,
  loading: null as Promise<void> | null,
  ready: false,
  listeners: new Set<() => void>(),
  snapshot: { items: [] as GalleryItem[], ready: false },
  lastCreated: 0,
}

export function subscribe(fn: () => void): () => void {
  state.listeners.add(fn)
  return () => {
    state.listeners.delete(fn)
  }
}

/** Rebuilds the newest first snapshot and tells subscribers. */
export function emit(): void {
  const items = Array.from(state.cache.values()).sort((a, b) => b.createdAt - a.createdAt)
  state.snapshot = { items, ready: state.ready }
  for (const fn of Array.from(state.listeners)) {
    try {
      fn()
    } catch {
      /* a broken subscriber must not stop the others */
    }
  }
}

/** Loads the database once, on first use. Never rejects. */
export function ensureLoaded(): Promise<void> {
  if (!state.loading) {
    state.loading = (async () => {
      try {
        state.backend = await openBackend()
        const all = await state.backend.getAll()
        for (const it of all) if (it && it.id && !state.cache.has(it.id)) state.cache.set(it.id, it)
      } catch {
        /* an empty gallery is fine */
      }
      state.ready = true
      emit()
    })()
  }
  return state.loading
}

/** Test helper: forget everything (and the in-memory fallback), as on a fresh profile. */
export function resetGalleryState(): void {
  state.cache.clear()
  state.backend = null
  state.loading = null
  state.ready = false
  state.listeners.clear()
  state.snapshot = { items: [], ready: false }
  state.lastCreated = 0
  resetMemoryBackend()
}

/** Test helper: forget the cache but keep stored items, as on a page reload. */
export function simulateReload(): void {
  state.cache.clear()
  state.backend = null
  state.loading = null
  state.ready = false
  state.snapshot = { items: [], ready: false }
}
