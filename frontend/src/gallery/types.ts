import type { ViewId } from '../views/meta'

/** Wave 10 gallery contract (orchestrator-owned, read-only for builders). Charts and result tables are collected in the browser and never sent anywhere. */
export interface GalleryOrigin {
  view: ViewId
  /** Ticker as the user typed it, when the result has one. */
  symbol?: string
  /** Short full-word description of the run, for example "Geometric Brownian Motion, 2,000 paths". */
  runLabel?: string
}

export interface ChartCapture {
  kind: 'chart'
  /** Full-word title shown in the gallery (no underscores or dashes). */
  title: string
  subtitle?: string
  origin: GalleryOrigin
  /** The Plotly figure as drawn: plain JSON (data + layout), enough to redraw it live. */
  figure: { data: unknown[]; layout: Record<string, unknown> }
  /** true when any trace is gl3d (no thumbnail is rendered for these). */
  is3d: boolean
  isSample?: boolean
}

export interface TableColumn {
  key: string
  label: string
  align?: 'left' | 'right'
}

export interface TableCapture {
  kind: 'table'
  title: string
  subtitle?: string
  origin: GalleryOrigin
  columns: TableColumn[]
  /** Cells already formatted for display, exactly as shown in the view. */
  rows: Record<string, string | number | null>[]
  note?: string
  isSample?: boolean
}

export type GalleryCapture = ChartCapture | TableCapture

export type GalleryItem = GalleryCapture & {
  id: string
  /** Milliseconds since the epoch. */
  createdAt: number
  pinned: boolean
  /** PNG data URL for 2D charts; absent for 3D charts and tables. */
  thumbnail?: string
  contentKey: string
}

/** Unpinned items kept at most; the oldest unpinned are evicted first. Pinned items are never evicted. */
export const GALLERY_UNPINNED_LIMIT = 150
