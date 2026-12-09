/** Text and numbers shown when the pointer or the keyboard is on a step of the main chart. */
import { fmtDate } from '../../lib/words'
import { fmtPercentile, fmtPrice } from '../../lib/format'
import { FAN_MARGIN, TOOLTIP_KEYS, nearestStep, type FanGeometry } from './fanFigure'

export interface Box {
  w: number
  h: number
}

/** The drawing area inside the margins, in px relative to the chart box. */
export function innerBox(box: Box) {
  const left = FAN_MARGIN.l
  const top = FAN_MARGIN.t
  const w = Math.max(1, box.w - FAN_MARGIN.l - FAN_MARGIN.r)
  const h = Math.max(1, box.h - FAN_MARGIN.t - FAN_MARGIN.b)
  return { left, top, w, h }
}

/** x pixel of a time. */
export function xToPx(g: FanGeometry, box: Box, t: number): number {
  const b = innerBox(box)
  const span = g.xMax - g.xMin
  return b.left + (span > 0 ? ((t - g.xMin) / span) * b.w : 0)
}

/** y pixel of a price. */
export function yToPx(g: FanGeometry, box: Box, v: number): number {
  const b = innerBox(box)
  const span = g.yMax - g.yMin
  return b.top + (span > 0 ? ((g.yMax - v) / span) * b.h : b.h / 2)
}

/** The step under a pointer (px relative to the chart box), or null when it is outside the drawing area. */
export function stepAtPx(g: FanGeometry, box: Box, px: number, py: number): { step: number; price: number } | null {
  const b = innerBox(box)
  if (px < b.left || px > b.left + b.w || py < b.top || py > b.top + b.h) return null
  const t = g.xMin + ((px - b.left) / b.w) * (g.xMax - g.xMin)
  const step = nearestStep(g.ms, t)
  if (step < 0) return null
  const price = g.yMax - ((py - b.top) / b.h) * (g.yMax - g.yMin)
  return { step, price }
}

/** The display path closest to a price at a step, when within `tolerancePx` of it. */
export function pathNear(paths: number[][], step: number, price: number, g: FanGeometry, box: Box, tolerancePx = 10): number | null {
  const b = innerBox(box)
  const perPx = (g.yMax - g.yMin) / b.h
  const tol = tolerancePx * perPx
  let best = -1
  let bestD = Infinity
  for (let i = 0; i < paths.length; i++) {
    const v = paths[i][step]
    if (typeof v !== 'number' || !Number.isFinite(v)) continue
    const d = Math.abs(v - price)
    if (d < bestD) {
      bestD = d
      best = i
    }
  }
  return best >= 0 && bestD <= tol ? best : null
}

export interface RowData {
  label: string
  value: string
  swatch?: boolean
}

/** "Day 126, 14 June 2027". */
export function stepHeader(dates: string[], step: number): string {
  return `Day ${step}, ${fmtDate(dates[step])}`
}

/** Tooltip rows for a step: p95, p75, median, p25, p5, then the highlighted path when there is one. */
export function stepRows(quantiles: Record<string, number[]>, paths: number[][], step: number, path: number | null): RowData[] {
  const rows: RowData[] = []
  for (const { key, percentile } of TOOLTIP_KEYS) {
    const v = quantiles[key]?.[step]
    if (typeof v !== 'number') continue
    rows.push({ label: fmtPercentile(percentile), value: fmtPrice(v), swatch: percentile === 50 })
  }
  if (path != null && paths[path]) rows.push({ label: `Path ${path + 1}`, value: fmtPrice(paths[path][step]), swatch: true })
  return rows
}

/** The one line mirrored into the live region: header, then every row. */
export function readoutText(dates: string[], rows: RowData[], step: number): string {
  return `${stepHeader(dates, step)}: ${rows.map((r) => `${r.label} ${r.value}`).join(', ')}`
}
