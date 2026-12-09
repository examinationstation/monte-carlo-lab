/** Text and numbers shown when the pointer or the keyboard is on a step of the main chart. */
import { fmtDate } from '../../lib/words'
import { fmtPercentile, fmtPrice } from '../../lib/format'
import { FAN_MARGIN, TOOLTIP_KEYS, nearestStep, type FanGeometry } from './fanFigure'

export interface Box {
  w: number
  h: number
}

/** The drawing area inside the margins, in px relative to the chart box. */
export function innerBox(box: Box, m: { l: number; r: number; t: number; b: number } = FAN_MARGIN) {
  const left = m.l
  const top = m.t
  const w = Math.max(1, box.w - m.l - m.r)
  const h = Math.max(1, box.h - m.t - m.b)
  return { left, top, w, h }
}

/** x pixel of a time. */
export function xToPx(g: FanGeometry, box: Box, t: number): number {
  const b = innerBox(box, g.margin)
  const span = g.xMax - g.xMin
  return b.left + (span > 0 ? ((t - g.xMin) / span) * b.w : 0)
}

/** y pixel of a price. */
export function yToPx(g: FanGeometry, box: Box, v: number): number {
  const b = innerBox(box, g.margin)
  const span = g.yMax - g.yMin
  return b.top + (span > 0 ? ((g.yMax - v) / span) * b.h : b.h / 2)
}

/** The step under a pointer (px relative to the chart box), or null when it is outside the drawing area. */
export function stepAtPx(g: FanGeometry, box: Box, px: number, py: number): { step: number; price: number } | null {
  const b = innerBox(box, g.margin)
  if (px < b.left || px > b.left + b.w || py < b.top || py > b.top + b.h) return null
  const t = g.xMin + ((px - b.left) / b.w) * (g.xMax - g.xMin)
  const step = nearestStep(g.ms, t)
  if (step < 0) return null
  const price = g.yMax - ((py - b.top) / b.h) * (g.yMax - g.yMin)
  return { step, price }
}

/** The display path closest to a price at a step, when within `tolerancePx` of it. */
export function pathNear(paths: number[][], step: number, price: number, g: FanGeometry, box: Box, tolerancePx = 10): number | null {
  const b = innerBox(box, g.margin)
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
  if (path != null && paths[path]) {
    rows.push({ label: `Path ${path + 1}`, value: fmtPrice(paths[path][step]), swatch: true })
    const about = pathPercentileText(quantiles, step, paths[path][step])
    if (about) rows.push({ label: about, value: '' })
  }
  return rows
}

/** The one line mirrored into the live region: header, then every row. */
export function readoutText(dates: string[], rows: RowData[], step: number): string {
  return `${stepHeader(dates, step)}: ${rows.map((r) => `${r.label} ${r.value}`.trim()).join(', ')}`
}

const PCT_KEYS: { key: string; p: number }[] = [
  { key: 'p01', p: 1 },
  { key: 'p05', p: 5 },
  { key: 'p25', p: 25 },
  { key: 'p50', p: 50 },
  { key: 'p75', p: 75 },
  { key: 'p95', p: 95 },
  { key: 'p99', p: 99 },
]

const ordinal = (n: number): string => {
  const m100 = n % 100
  const m10 = n % 10
  return `${n}${m100 >= 11 && m100 <= 13 ? 'th' : m10 === 1 ? 'st' : m10 === 2 ? 'nd' : m10 === 3 ? 'rd' : 'th'}`
}

/**
 * Where a value sits among the simulated paths at one step, from the stored quantile columns: piecewise linear between
 * p01 and p99, `'<1'` below p01 and `'>99'` above p99. Null when fewer than two columns are usable.
 */
export function pathPercentile(quantiles: Record<string, number[]>, step: number, value: number): number | '<1' | '>99' | null {
  if (!Number.isFinite(value)) return null
  const pts: { p: number; v: number }[] = []
  for (const { key, p } of PCT_KEYS) {
    const v = quantiles[key]?.[step]
    if (typeof v === 'number' && Number.isFinite(v)) pts.push({ p, v })
  }
  if (pts.length < 2) return null
  if (value < pts[0].v) return '<1'
  if (value > pts[pts.length - 1].v) return '>99'
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    if (value <= b.v) return b.v > a.v ? a.p + ((value - a.v) / (b.v - a.v)) * (b.p - a.p) : b.p
  }
  return pts[pts.length - 1].p
}

/** "About the 83rd percentile at this date", "Below the 1st percentile at this date", or null. */
export function pathPercentileText(quantiles: Record<string, number[]>, step: number, value: number): string | null {
  const r = pathPercentile(quantiles, step, value)
  if (r == null) return null
  if (r === '<1') return 'Below the 1st percentile at this date'
  if (r === '>99') return 'Above the 99th percentile at this date'
  return `About the ${ordinal(Math.min(99, Math.max(1, Math.round(r))))} percentile at this date`
}
