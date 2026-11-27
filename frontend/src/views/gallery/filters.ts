import type { GalleryItem } from '../../gallery/types'
import { VIEW_BY_ID, type ViewId } from '../meta'
import { tidy } from './format'

export type KindFilter = 'all' | 'chart' | 'table' | 'saved'
export type SortOrder = 'newest' | 'oldest'

export interface GalleryFilters {
  kind: KindFilter
  view: ViewId | 'all'
  ticker: string
  query: string
  sort: SortOrder
}

export const DEFAULT_FILTERS: GalleryFilters = { kind: 'all', view: 'all', ticker: 'all', query: '', sort: 'newest' }

const STORAGE_KEY = 'omega.gallery.filters'

export function loadFilters(): GalleryFilters {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_FILTERS
    const p = JSON.parse(raw) as Partial<GalleryFilters>
    return {
      kind: p.kind === 'chart' || p.kind === 'table' || p.kind === 'saved' ? p.kind : 'all',
      view: typeof p.view === 'string' && (p.view === 'all' || p.view in VIEW_BY_ID) ? (p.view as GalleryFilters['view']) : 'all',
      ticker: typeof p.ticker === 'string' && p.ticker ? p.ticker : 'all',
      query: typeof p.query === 'string' ? p.query : '',
      sort: p.sort === 'oldest' ? 'oldest' : 'newest',
    }
  } catch {
    return DEFAULT_FILTERS
  }
}

export function saveFilters(f: GalleryFilters): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(f))
  } catch {
    /* private mode: filters just do not persist */
  }
}

export function viewName(view: ViewId): string {
  return VIEW_BY_ID[view]?.label ?? tidy(String(view))
}

export function isFiltered(f: GalleryFilters): boolean {
  return f.kind !== 'all' || f.view !== 'all' || f.ticker !== 'all' || f.query.trim() !== ''
}

export function applyFilters(items: GalleryItem[], f: GalleryFilters): GalleryItem[] {
  const q = f.query.trim().toLowerCase()
  const out = items.filter((it) => {
    if (f.kind === 'chart' && it.kind !== 'chart') return false
    if (f.kind === 'table' && it.kind !== 'table') return false
    if (f.kind === 'saved' && !it.pinned) return false
    if (f.view !== 'all' && it.origin.view !== f.view) return false
    if (f.ticker !== 'all' && it.origin.symbol !== f.ticker) return false
    if (q) {
      const hay = `${tidy(it.title)} ${tidy(it.subtitle)} ${tidy(it.origin.runLabel)} ${viewName(it.origin.view)} ${it.origin.symbol ?? ''}`.toLowerCase()
      if (!q.split(/\s+/).every((w) => hay.includes(w))) return false
    }
    return true
  })
  out.sort((a, b) => (f.sort === 'newest' ? b.createdAt - a.createdAt : a.createdAt - b.createdAt))
  return out
}
