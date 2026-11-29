/**
 * The gallery store: charts and prediction tables kept in the browser (IndexedDB, with an in-memory fallback).
 * Nothing here ever throws into the UI and nothing is sent anywhere.
 */
import { useSyncExternalStore } from 'react'
import { contentKeyOf, normaliseCapture } from './internal/normalise'
import { emit, ensureLoaded, state, subscribe } from './internal/state'
import { enqueueThumbnail } from './internal/thumbnail'
import { GALLERY_UNPINNED_LIMIT, type GalleryCapture, type GalleryItem } from './types'

export type { GalleryCapture, GalleryItem } from './types'

export function galleryContentKey(c: GalleryCapture): string {
  try {
    return contentKeyOf(c)
  } catch {
    return `${c.kind}:${c.origin.view}:${c.title}`
  }
}

function makeId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  } catch {
    /* fall through */
  }
  return `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
}

function findByKey(key: string): GalleryItem | undefined {
  for (const it of state.cache.values()) if (it.contentKey === key) return it
  return undefined
}

/** Ids whose write to the browser database failed (or that only live in memory): kept for this visit only. */
const visitOnly = new Set<string>()

/** True when the item is held in memory only, so a reload will lose it. */
export function isKeptForVisitOnly(id: string): boolean {
  return visitOnly.has(id)
}

async function persist(item: GalleryItem): Promise<void> {
  try {
    if (!state.backend) throw new Error('no backend')
    await state.backend.put(item)
    visitOnly.delete(item.id)
  } catch {
    visitOnly.add(item.id) // the cache still holds it for this visit
  }
}

async function forget(ids: string[]): Promise<void> {
  try {
    await state.backend?.remove(ids)
  } catch {
    /* ignore */
  }
}

function evict(): string[] {
  const unpinned = Array.from(state.cache.values())
    .filter((i) => !i.pinned)
    .sort((a, b) => a.createdAt - b.createdAt)
  const gone: string[] = []
  while (unpinned.length - gone.length > GALLERY_UNPINNED_LIMIT) {
    const victim = unpinned[gone.length]
    state.cache.delete(victim.id)
    gone.push(victim.id)
  }
  return gone
}

export async function addToGallery(c: GalleryCapture, opts?: { pin?: boolean }): Promise<GalleryItem | null> {
  try {
    await ensureLoaded()
    const contentKey = galleryContentKey(c)
    const existing = findByKey(contentKey)
    if (existing) {
      if (opts?.pin && !existing.pinned) await setPinned(existing.id, true)
      return state.cache.get(existing.id) ?? existing
    }
    const norm = normaliseCapture(c)
    const createdAt = Math.max(Date.now(), state.lastCreated + 1)
    state.lastCreated = createdAt
    const item: GalleryItem = { ...norm, id: makeId(), createdAt, pinned: !!opts?.pin, contentKey }
    state.cache.set(item.id, item)
    const gone = evict()
    emit()
    await persist(item)
    if (gone.length) await forget(gone)
    enqueueThumbnail(item, (id, png) => void attachThumbnail(id, png))
    return state.cache.get(item.id) ?? item
  } catch {
    return null
  }
}

async function attachThumbnail(id: string, png: string): Promise<void> {
  const cur = state.cache.get(id)
  if (!cur) return
  const next = { ...cur, thumbnail: png }
  state.cache.set(id, next)
  emit()
  await persist(next)
}

export async function removeFromGallery(id: string): Promise<void> {
  try {
    await ensureLoaded()
    if (!state.cache.delete(id)) return
    emit()
    await forget([id])
  } catch {
    /* ignore */
  }
}

export async function setPinned(id: string, pinned: boolean): Promise<void> {
  try {
    await ensureLoaded()
    const cur = state.cache.get(id)
    if (!cur || cur.pinned === pinned) return
    const next = { ...cur, pinned }
    state.cache.set(id, next)
    emit()
    await persist(next)
  } catch {
    /* ignore */
  }
}

export async function clearUnpinned(): Promise<number> {
  try {
    await ensureLoaded()
    const ids = Array.from(state.cache.values())
      .filter((i) => !i.pinned)
      .map((i) => i.id)
    if (ids.length === 0) return 0
    for (const id of ids) state.cache.delete(id)
    emit()
    await forget(ids)
    return ids.length
  } catch {
    return 0
  }
}

const getItemsSnapshot = () => state.snapshot

export function useGalleryItems(): { items: GalleryItem[]; ready: boolean } {
  void ensureLoaded()
  return useSyncExternalStore(subscribe, getItemsSnapshot, getItemsSnapshot)
}

export function useGalleryCount(): number {
  void ensureLoaded()
  return useSyncExternalStore(subscribe, () => state.snapshot.items.length, () => 0)
}

export function isInGallery(contentKey: string): boolean {
  void ensureLoaded()
  return findByKey(contentKey) !== undefined
}
