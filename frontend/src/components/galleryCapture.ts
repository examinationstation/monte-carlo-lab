import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { addToGallery, galleryContentKey, isKeptForVisitOnly, setPinned, useGalleryItems } from '../gallery/store'
import type { ChartCapture, GalleryOrigin, TableCapture } from '../gallery/types'
import { plainWords } from '../lib/words'
import { toast } from './Toast'
import { useCurrentViewId } from './viewContext'

/** Where a chart or table came from: the view comes from context, the rest from the card's props. */
export type GalleryOriginProps = { symbol?: string; runLabel?: string }

/** Idle-time scheduling that never blocks a render. */
function idle(fn: () => void): () => void {
  const w = window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (h: number) => void }
  if (typeof w.requestIdleCallback === 'function') {
    const h = w.requestIdleCallback(fn, { timeout: 2000 })
    return () => w.cancelIdleCallback?.(h)
  }
  const h = window.setTimeout(fn, 50)
  return () => window.clearTimeout(h)
}

const quiet = (p: Promise<unknown> | undefined) => {
  void Promise.resolve(p).catch(() => undefined)
}

/** Plotly figure as plain JSON (typed arrays become arrays, functions are dropped). Null when it is too large to keep. */
export function plainFigure(data: unknown, layout: unknown): { data: unknown[]; layout: Record<string, unknown> } | null {
  try {
    const text = JSON.stringify({ data, layout }, (_k, v) => (ArrayBuffer.isView(v) && !(v instanceof DataView) ? Array.from(v as unknown as ArrayLike<number>) : v))
    if (text.length > 8_000_000) return null
    const o = JSON.parse(text) as { data: unknown[]; layout: Record<string, unknown> }
    if (!Array.isArray(o.data) || o.data.length === 0) return null
    const layoutOut = { ...(o.layout ?? {}) }
    delete layoutOut.width
    delete layoutOut.height
    delete layoutOut.template
    layoutOut.autosize = true
    return { data: o.data, layout: layoutOut }
  } catch {
    return null
  }
}

const THREE_D = /3d$|^(surface|mesh3d|volume|isosurface|cone|streamtube)$/

export function is3dFigure(data: unknown[]): boolean {
  return data.some((t) => typeof (t as { type?: unknown })?.type === 'string' && THREE_D.test((t as { type: string }).type))
}

interface PlotlyEl extends HTMLElement {
  data?: unknown[]
  layout?: Record<string, unknown>
  _fullLayout?: unknown
  on?: (ev: string, fn: () => void) => void
  removeListener?: (ev: string, fn: () => void) => void
}

export interface ChartCaptureOptions {
  title: string
  subtitle?: string
  origin?: GalleryOriginProps
  isSample?: boolean
  /** false disables automatic capture (Home terrain, previews). Pinning still works. */
  collect?: boolean
}

/**
 * Chart collection for a ChartCard. Watches the card body for the Plotly plot, waits for `plotly_afterplot` (debounced
 * 600 ms, then idle time), builds a ChartCapture from `gd.data` and `gd.layout` and hands it to the gallery store.
 * A camera-only relayout does not create items (the store dedupes by content key, and an unchanged `gd.data` is skipped).
 * Nothing is captured unless Plotly really drew (`gd._fullLayout`), so the jsdom Plotly mock is never collected.
 */
export function useChartGallery(body: RefObject<HTMLElement | null>, opts: ChartCaptureOptions, rebindKey?: unknown) {
  const view = useCurrentViewId()
  const optsRef = useRef(opts)
  optsRef.current = opts
  const viewRef = useRef(view)
  viewRef.current = view
  const lastData = useRef<unknown>(null)
  const lastKey = useRef<string | null>(null)
  const lastMeta = useRef<string | null>(null)
  const [key, setKey] = useState<string | null>(null)
  const { items } = useGalleryItems()
  const item = key ? items.find((i) => i.contentKey === key) : undefined

  const build = useCallback((): ChartCapture | null => {
    const el = body.current?.querySelector<PlotlyEl>('.js-plotly-plot')
    if (!el || !el._fullLayout || !Array.isArray(el.data) || el.data.length === 0) return null
    const fig = plainFigure(el.data, el.layout)
    if (!fig) return null
    const o = optsRef.current
    const origin: GalleryOrigin = {
      view: viewRef.current,
      ...(o.origin?.symbol ? { symbol: o.origin.symbol } : {}),
      ...(o.origin?.runLabel ? { runLabel: plainWords(o.origin.runLabel) } : {}),
    }
    return {
      kind: 'chart',
      title: plainWords(o.title),
      ...(o.subtitle ? { subtitle: plainWords(o.subtitle) } : {}),
      origin,
      figure: fig,
      is3d: is3dFigure(fig.data),
      ...(o.isSample ? { isSample: true } : {}),
    }
  }, [body])

  const capture = useCallback(() => {
    const el = body.current?.querySelector<PlotlyEl>('.js-plotly-plot')
    const o0 = optsRef.current
    const meta = `${o0.title}${o0.subtitle ?? ''}${o0.origin?.symbol ?? ''}${o0.origin?.runLabel ?? ''}${viewRef.current}`
    if (!el || (lastData.current === el.data && lastMeta.current === meta)) return // a camera move or a resize: same data, same labels
    const c = build()
    if (!c) return
    lastData.current = el.data
    lastMeta.current = meta
    const k = galleryContentKey(c)
    setKey(k)
    if (lastKey.current === k) return
    lastKey.current = k
    if (optsRef.current.collect === false) return
    quiet(addToGallery(c))
  }, [body, build])

  useEffect(() => {
    const host = body.current
    if (!host || typeof window === 'undefined') return
    let timer = 0
    let cancelIdle: (() => void) | null = null
    let raf = 0
    let attached: PlotlyEl | null = null
    const onDraw = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        cancelIdle?.()
        cancelIdle = idle(capture)
      }, 600)
    }
    const attach = () => {
      raf = 0
      const el = host.querySelector<PlotlyEl>('.js-plotly-plot')
      if (!el || typeof el.on !== 'function') return
      // Plotly's purge drops listeners: removing first makes this idempotent.
      el.removeListener?.('plotly_afterplot', onDraw)
      el.on('plotly_afterplot', onDraw)
      if (attached !== el) {
        attached = el
        onDraw()
      }
    }
    const schedule = () => {
      if (!raf) raf = window.requestAnimationFrame(attach)
    }
    schedule()
    const mo = typeof MutationObserver === 'undefined' ? null : new MutationObserver(schedule)
    mo?.observe(host, { childList: true, subtree: true })
    return () => {
      mo?.disconnect()
      window.clearTimeout(timer)
      cancelIdle?.()
      if (raf) window.cancelAnimationFrame(raf)
      attached?.removeListener?.('plotly_afterplot', onDraw)
    }
  }, [body, capture, rebindKey])

  // A new title, subtitle or origin on the same drawn data is a new capture (no redraw will announce it).
  const metaSig = `${opts.title}|${opts.subtitle ?? ''}|${opts.origin?.symbol ?? ''}|${opts.origin?.runLabel ?? ''}`
  const firstMeta = useRef(true)
  useEffect(() => {
    if (firstMeta.current) {
      firstMeta.current = false
      return
    }
    return idle(capture)
  }, [metaSig, capture])

  const pinned = !!item?.pinned
  const toggle = useCallback(async () => {
    const c = build()
    const k = c ? galleryContentKey(c) : key
    const existing = k ? items.find((i) => i.contentKey === k) : undefined
    if (existing) {
      await setPinned(existing.id, !existing.pinned)
      toast(existing.pinned ? 'Removed from your saved items.' : 'Saved to your gallery.')
      return
    }
    if (!c) {
      toast('The chart is still drawing. Try again in a moment.', 'info')
      return
    }
    const saved = await addToGallery(c, { pin: true })
    toast(saveMessage(saved?.id))
  }, [build, items, key])

  return { pinned, toggle, ready: key != null }
}

export function saveMessage(id: string | undefined): string {
  return id && isKeptForVisitOnly(id) ? 'Saved for this visit only. This browser could not store it, so it will be gone after a reload.' : 'Saved to your gallery.'
}

export interface TableCaptureOptions {
  title: string
  subtitle?: string
  columns: TableCapture['columns']
  rows: TableCapture['rows']
  note?: string
  isSample?: boolean
  origin?: GalleryOriginProps
  collect?: boolean
}

/** Table collection for a TableCard: captured in idle time whenever the rows change. Same pin behaviour as charts. */
export function useTableGallery(opts: TableCaptureOptions) {
  const view = useCurrentViewId()
  const { items } = useGalleryItems()
  const optsRef = useRef(opts)
  optsRef.current = opts
  const build = useCallback((): TableCapture | null => {
    const o = optsRef.current
    if (!o.rows || o.rows.length === 0 || o.columns.length === 0) return null
    return {
      kind: 'table',
      title: plainWords(o.title),
      ...(o.subtitle ? { subtitle: plainWords(o.subtitle) } : {}),
      origin: { view, ...(o.origin?.symbol ? { symbol: o.origin.symbol } : {}), ...(o.origin?.runLabel ? { runLabel: plainWords(o.origin.runLabel) } : {}) },
      columns: o.columns,
      rows: o.rows,
      ...(o.note ? { note: plainWords(o.note) } : {}),
      ...(o.isSample ? { isSample: true } : {}),
    }
  }, [view])
  const [key, setKey] = useState<string | null>(null)
  const sig = opts.rows ? `${opts.title}|${opts.subtitle ?? ''}|${opts.origin?.symbol ?? ''}|${opts.origin?.runLabel ?? ''}|${opts.columns.map((c) => `${c.key}:${c.label}`).join(',')}|${opts.rows.length}|${JSON.stringify(opts.rows.slice(0, 60))}` : ''
  useEffect(() => {
    const c = build()
    if (!c) return
    setKey(galleryContentKey(c))
    if (optsRef.current.collect === false) return
    return idle(() => quiet(addToGallery(c)))
  }, [sig, build])
  const item = key ? items.find((i) => i.contentKey === key) : undefined
  const toggle = useCallback(async () => {
    const c = build()
    if (!c) return
    const k = galleryContentKey(c)
    const existing = items.find((i) => i.contentKey === k)
    if (existing) {
      await setPinned(existing.id, !existing.pinned)
      toast(existing.pinned ? 'Removed from your saved items.' : 'Saved to your gallery.')
      return
    }
    const saved = await addToGallery(c, { pin: true })
    toast(saveMessage(saved?.id))
  }, [build, items])
  return { pinned: !!item?.pinned, toggle, ready: key != null }
}
