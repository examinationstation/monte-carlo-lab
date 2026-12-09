/**
 * Client-side series metrics for the dashboard. Pure functions over a close series (adjusted close, oldest first).
 * Returns are LOG returns; volatility is annualised with `ppy` periods (252 equities, 365 crypto, from the data response).
 * Any non-finite close, or a series too short for the question, gives null (never a made up number).
 */

const ok = (c: number) => Number.isFinite(c) && c > 0

/** Log returns of a close series. Null when any close is not a finite positive number or there are fewer than 2. */
export function logReturns(close: readonly number[]): number[] | null {
  if (close.length < 2 || !close.every(ok)) return null
  const out: number[] = new Array(close.length - 1)
  for (let i = 1; i < close.length; i++) out[i - 1] = Math.log(close[i] / close[i - 1])
  return out
}

/** Sample (n - 1) standard deviation. Null for fewer than 2 values. */
export function sampleStd(x: readonly number[]): number | null {
  const n = x.length
  if (n < 2) return null
  let m = 0
  for (const v of x) m += v
  m /= n
  let s = 0
  for (const v of x) s += (v - m) * (v - m)
  return Math.sqrt(s / (n - 1))
}

/** Annualised realised volatility over the last `bars` returns (default all). Needs at least 2 returns. */
export function realisedVol(close: readonly number[], ppy: number, bars?: number): number | null {
  const r = logReturns(close)
  if (!r || !(ppy > 0)) return null
  const w = bars == null ? r : r.slice(-Math.max(2, Math.trunc(bars)))
  const sd = sampleStd(w)
  return sd == null ? null : sd * Math.sqrt(ppy)
}

/** Largest peak to trough fall as a NEGATIVE fraction (0 for a series that never falls). Null for fewer than 2 valid closes. */
export function maxDrawdown(close: readonly number[]): number | null {
  if (close.length < 2 || !close.every(ok)) return null
  let peak = close[0]
  let worst = 0
  for (const c of close) {
    if (c > peak) peak = c
    const dd = c / peak - 1
    if (dd < worst) worst = dd
  }
  return worst
}

/** Simple return over the last `bars` bars (one year = ppy bars). Null when the series has fewer than bars + 1 closes. */
export function trailingReturn(close: readonly number[], bars: number): number | null {
  const n = Math.trunc(bars)
  if (!(n >= 1) || close.length < n + 1) return null
  const a = close[close.length - 1 - n]
  const b = close[close.length - 1]
  return ok(a) && ok(b) ? b / a - 1 : null
}

/** Rolling annualised volatility: one value per window of `window` returns, so close.length - window values. Empty when too short. */
export function rollingVol(close: readonly number[], window: number, ppy: number): number[] {
  const r = logReturns(close)
  const w = Math.trunc(window)
  if (!r || w < 2 || r.length < w || !(ppy > 0)) return []
  const out: number[] = []
  const k = Math.sqrt(ppy)
  for (let i = w; i <= r.length; i++) {
    const sd = sampleStd(r.slice(i - w, i))
    out.push((sd as number) * k)
  }
  return out
}

export interface VolSummary {
  current: number
  /** Mean of the rolling values over the last `ppy` bars (about one year). */
  average: number
  peak: number
  peakIndex: number
}

/** Header numbers of the telemetry panel from a rolling series. Null for an empty series. */
export function summariseVol(rolling: readonly number[], ppy: number): VolSummary | null {
  if (rolling.length === 0) return null
  const tail = rolling.slice(-Math.max(1, Math.trunc(ppy)))
  const average = tail.reduce((a, b) => a + b, 0) / tail.length
  let peakIndex = 0
  for (let i = 1; i < rolling.length; i++) if (rolling[i] > rolling[peakIndex]) peakIndex = i
  return { current: rolling[rolling.length - 1], average, peak: rolling[peakIndex], peakIndex }
}

/** Sparkline geometry in a w x h box: the line points, the closed area path, and the marker for the peak. Null below 2 points. */
export function sparkPaths(values: readonly number[], w: number, h: number, pad = 4): { line: string; area: string; peak: { x: number; y: number } } | null {
  const n = values.length
  if (n < 2 || !values.every(Number.isFinite)) return null
  let lo = Infinity
  let hi = -Infinity
  let pk = 0
  values.forEach((v, i) => {
    if (v < lo) lo = v
    if (v > hi) {
      hi = v
      pk = i
    }
  })
  const span = hi - lo || 1
  const x = (i: number) => pad + (i / (n - 1)) * (w - 2 * pad)
  const y = (v: number) => h - pad - ((v - lo) / span) * (h - 2 * pad)
  const r1 = (n: number) => Math.round(n * 10) / 10
  const pts = values.map((v, i) => `${r1(x(i))},${r1(y(v))}`)
  const line = `M${pts.join('L')}`
  return { line, area: `${line}L${r1(x(n - 1))},${h}L${r1(x(0))},${h}Z`, peak: { x: x(pk), y: y(values[pk]) } }
}

/** Data freshness from the last bar's date: ok within 5 days, stale up to 14, old beyond; sample data is never "ok". Null for an unreadable date. */
export function freshness(lastDate: string, now: number, isSample: boolean): 'ok' | 'stale' | 'old' | 'sample' | null {
  if (isSample) return 'sample'
  const t = Date.parse(lastDate)
  if (!Number.isFinite(t)) return null
  const days = (now - t) / 86_400_000
  return days <= 5 ? 'ok' : days <= 14 ? 'stale' : 'old'
}
