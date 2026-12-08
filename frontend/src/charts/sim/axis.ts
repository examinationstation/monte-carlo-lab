/**
 * Date ticks for the fan's x axis: a handful of month or year ticks, horizontal, never closer than `MIN_TICK_PX`.
 * Pure: takes the time span (ms) and the chart width in px.
 */

export const MIN_TICK_PX = 56
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAY = 86_400_000
/** Left plus right plot margin that the figure uses (FAN_MARGIN.l plus the narrowest right margin). */
const SIDE_PX = 72

function label(ms: number, mode: 'year' | 'month' | 'day', compact: boolean): string {
  const d = new Date(ms)
  const y = d.getUTCFullYear()
  if (mode === 'year') return String(y)
  if (mode === 'day') return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`
  return compact ? `${MONTHS[d.getUTCMonth()]} '${String(y).slice(2)}` : `${MONTHS[d.getUTCMonth()]} ${y}`
}

/** Drop ticks closer than MIN_TICK_PX to the previous kept one. */
function thin(vals: number[], pxPerMs: number): number[] {
  const out: number[] = []
  for (const v of vals) if (out.length === 0 || (v - out[out.length - 1]) * pxPerMs >= MIN_TICK_PX) out.push(v)
  return out
}

export function dateTicks(ms: ArrayLike<number>, widthPx: number, compact: boolean): { tickvals: number[]; ticktext: string[] } {
  if (ms.length === 0) return { tickvals: [], ticktext: [] }
  let lo = Infinity
  let hi = -Infinity
  // The array is a time axis: sorted in practice, but min and max keep this safe for any order.
  const first = ms[0]
  const last = ms[ms.length - 1]
  lo = Math.min(first, last)
  hi = Math.max(first, last)
  if (ms.length > 2) for (let i = 1; i < ms.length - 1; i += Math.max(1, Math.floor(ms.length / 64))) {
    if (ms[i] < lo) lo = ms[i]
    if (ms[i] > hi) hi = ms[i]
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) {
    return Number.isFinite(lo) ? { tickvals: [lo], ticktext: [label(lo, 'day', compact)] } : { tickvals: [], ticktext: [] }
  }
  const plotW = Math.max(widthPx - SIDE_PX, MIN_TICK_PX)
  const pxPerMs = plotW / (hi - lo)
  const maxTicks = Math.max(2, Math.min(compact ? 5 : 8, Math.floor(plotW / MIN_TICK_PX)))
  const span = hi - lo

  if (span < 75 * DAY) {
    // Short span: day ticks at a step that fits.
    const steps = [1, 2, 5, 7, 14, 28]
    const step = steps.find((s) => Math.floor(span / (s * DAY)) + 1 <= maxTicks) ?? 28
    const start = Math.ceil(lo / (step * DAY)) * step * DAY
    const vals: number[] = []
    for (let v = start; v <= hi; v += step * DAY) vals.push(v)
    const kept = thin(vals, pxPerMs)
    return { tickvals: kept, ticktext: kept.map((v) => label(v, 'day', compact)) }
  }

  const years = span / (365.25 * DAY)
  const yearOnly = years > 3
  const stepsM = yearOnly ? [12, 24, 36, 60, 120, 240] : [1, 2, 3, 6, 12]
  const d0 = new Date(lo)
  const firstIdx = d0.getUTCFullYear() * 12 + d0.getUTCMonth()
  const count = (s: number) => {
    const a = Math.ceil(firstIdx / s) * s
    let c = 0
    for (let k = a; monthStart(k) <= hi; k += s) if (monthStart(k) >= lo) c++
    return c
  }
  const step = stepsM.find((s) => count(s) <= maxTicks) ?? stepsM[stepsM.length - 1]
  const vals: number[] = []
  for (let k = Math.ceil(firstIdx / step) * step; monthStart(k) <= hi; k += step) if (monthStart(k) >= lo) vals.push(monthStart(k))
  const kept = thin(vals, pxPerMs)
  const mode = yearOnly ? 'year' : 'month'
  return { tickvals: kept, ticktext: kept.map((v) => label(v, mode, compact)) }
}

/** ms of the first day of month index `k` (year * 12 + month), UTC. */
function monthStart(k: number): number {
  const y = Math.floor(k / 12)
  const m = k - y * 12
  const d = new Date(0)
  d.setUTCFullYear(y, m, 1)
  d.setUTCHours(0, 0, 0, 0)
  return d.getTime()
}
