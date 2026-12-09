import { useCallback, useEffect, useRef, useState } from 'react'
import { fmtDate } from '../../lib/words'

export type XRange = [number, number]

/** Smallest zoom: this many forecast steps stay inside the window. */
export const MIN_ZOOM_STEPS = 3

/** Number of steps of `ms` inside [lo, hi]. */
export function stepsInside(ms: ArrayLike<number>, lo: number, hi: number): number {
  let c = 0
  for (let i = 0; i < ms.length; i++) if (ms[i] >= lo && ms[i] <= hi) c++
  return c
}

/**
 * Turns a wanted window into the one to show. `null` means the whole extent (no zoom); `undefined` means the window is
 * too small (under MIN_ZOOM_STEPS steps) and must be ignored. The window is moved, never resized, to stay inside `full`.
 */
export function fitWindow(ms: ArrayLike<number>, full: XRange, lo: number, hi: number): XRange | null | undefined {
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return undefined
  const span = hi - lo
  if (span >= full[1] - full[0]) return null
  let a = lo
  let b = hi
  if (a < full[0]) {
    a = full[0]
    b = a + span
  }
  if (b > full[1]) {
    b = full[1]
    a = b - span
  }
  if (stepsInside(ms, a, b) < MIN_ZOOM_STEPS) return undefined
  return [a, b]
}

/** The window after a keyboard zoom: `factor` below 1 zooms in, above 1 out, around `center` (ms). */
export function zoomAround(ms: ArrayLike<number>, full: XRange, current: XRange | null, factor: number, center: number): XRange | null | undefined {
  const [lo, hi] = current ?? full
  const span = (hi - lo) * factor
  const c = Math.min(hi, Math.max(lo, center))
  const frac = hi > lo ? (c - lo) / (hi - lo) : 0.5
  return fitWindow(ms, full, c - span * frac, c + span * (1 - frac))
}

const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10)

export interface ZoomApi {
  xRange: XRange | null
  /** Pixel x of the rectangle being dragged (relative to the chart box), or null. */
  drag: { x0: number; x1: number } | null
  /** Text for the polite live region ('' until something changes). */
  announcement: string
  setDrag: (d: { x0: number; x1: number } | null) => void
  /** Zoom to [t0, t1] ms (any order). Ignored under MIN_ZOOM_STEPS steps. */
  zoomTo: (t0: number, t1: number) => void
  /** factor 0.5 zooms in, 2 zooms out, around `center` ms. */
  zoomBy: (factor: number, center: number | null) => void
  reset: () => void
}

/**
 * Zoom state of the main chart (a time window in ms). `getFull` returns the whole unzoomed extent. The window is part of
 * the figure (y autoscales to what is visible); `onChange` reports whether it is zoomed.
 */
export function useZoom(o: { ms: ArrayLike<number>; getFull: () => XRange | null; onChange?: (zoomed: boolean) => void }): ZoomApi {
  const [xRange, setXRange] = useState<XRange | null>(null)
  const [drag, setDrag] = useState<{ x0: number; x1: number } | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const cur = useRef<XRange | null>(null)
  const onChange = useRef(o.onChange)
  const msRef = useRef(o.ms)
  const fullRef = useRef(o.getFull)
  useEffect(() => {
    onChange.current = o.onChange
    msRef.current = o.ms
    fullRef.current = o.getFull
  })

  const commit = useCallback((next: XRange | null) => {
    const was = cur.current != null
    cur.current = next
    setXRange(next)
    setAnnouncement(next ? `Zoomed to ${fmtDate(isoDay(next[0]))} to ${fmtDate(isoDay(next[1]))}` : 'Zoom reset')
    if (was !== (next != null)) onChange.current?.(next != null)
  }, [])

  const zoomTo = useCallback(
    (t0: number, t1: number) => {
      const full = fullRef.current()
      if (!full) return
      const r = fitWindow(msRef.current, full, Math.min(t0, t1), Math.max(t0, t1))
      if (r === undefined) return
      commit(r)
    },
    [commit],
  )
  const zoomBy = useCallback(
    (factor: number, center: number | null) => {
      const full = fullRef.current()
      if (!full) return
      const c = center ?? (cur.current ? (cur.current[0] + cur.current[1]) / 2 : (full[0] + full[1]) / 2)
      const r = zoomAround(msRef.current, full, cur.current, factor, c)
      if (r === undefined) return
      if (r == null && cur.current == null) return
      commit(r)
    },
    [commit],
  )
  const reset = useCallback(() => {
    if (cur.current == null) return
    commit(null)
  }, [commit])

  // A new result (different dates) drops the zoom: its window means nothing for the new axis.
  const first = o.ms[0]
  const last = o.ms[o.ms.length - 1]
  useEffect(() => {
    if (cur.current == null) return
    cur.current = null
    setXRange(null)
    setAnnouncement('')
    onChange.current?.(false)
  }, [first, last])

  return { xRange, drag, announcement, setDrag, zoomTo, zoomBy, reset }
}
