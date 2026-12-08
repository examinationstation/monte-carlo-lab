/**
 * Density-over-horizon surface maths (pure: no React, no Plotly).
 *
 * Input is the path matrix the API returns (`display_paths`: paths x (horizon + 1) prices, column 0 = S0).
 * For each sampled horizon h the terminal return of every path, `(S_h / S0 - 1) * 100` in percent, is smoothed
 * with a Gaussian kernel (Silverman bandwidth for that horizon) and evaluated on ONE shared return grid.
 * `z[row][bin]` is a probability density per percentage point; each row integrates to the share of paths
 * inside the return window (1 when `range` is 'minmax' with enough padding).
 *
 * Nothing here is invented: every number comes from the paths that were passed in.
 */
import { fmtInt, fmtPct } from '../../lib/format'

export const DENSITY_SURFACE_DEFAULTS = {
  horizons: 12,
  bins: 80,
  maxPaths: 2000,
  trim: 0.005,
  startStep: 1,
} as const

export interface DensitySurfaceOptions {
  /** How many horizons to sample (default 12; always includes the first and last used step). */
  horizons?: number
  /** Return bins on the shared grid (default 80). */
  bins?: number
  /** Use at most this many paths (default 2000). */
  maxPaths?: number
  /** 'trim': window = pooled [trim, 1 - trim] return quantiles (default); 'minmax': pooled min..max, padded by 3 bandwidths. */
  range?: 'trim' | 'minmax'
  /** Tail share dropped at each end for range 'trim' (default 0.005). */
  trim?: number
  /** First horizon (step index) drawn (default 1: step 0 is a spike at 0% for every path). */
  startStep?: number
  /** Starting price. Default: the median of column 0 of the paths. */
  S0?: number
}

export interface DensitySurface {
  /** Horizon of each row, in steps (trading days), ascending. */
  horizons: number[]
  /** Terminal return in percent at the centre of each grid bin. */
  returns: number[]
  binWidth: number
  /** z[row][bin]: density per percentage point. */
  z: number[][]
  zMax: number
  /** Share of each row's paths that fall inside the return window. */
  inWindow: number[]
  nPaths: number
  S0: number
  /** Per-row real statistics from the paths (percent). */
  p05: number[]
  p50: number[]
  p95: number[]
  /** Share of paths with a positive return at each horizon (0..1). */
  pUp: number[]
  /** Density at the median return of each row (for the ridge line). */
  z50: number[]
}

/** Terminal returns in percent at one step for all usable paths. */
export function returnsAtStep(paths: ArrayLike<number>[], step: number, S0: number): Float64Array {
  const out: number[] = []
  for (const p of paths) {
    const x = p[step]
    if (Number.isFinite(x)) out.push((x / S0 - 1) * 100)
  }
  const a = Float64Array.from(out)
  a.sort()
  return a
}

/** Gaussian kernel density at `x` of the sample `v` with bandwidth `h` (density per unit of x). */
export function gaussianKde(v: ArrayLike<number>, h: number, x: number): number {
  const n = v.length
  if (n === 0 || !(h > 0)) return 0
  let s = 0
  const inv = 1 / h
  for (let i = 0; i < n; i++) {
    const u = (x - v[i]) * inv
    if (u > -6 && u < 6) s += Math.exp(-0.5 * u * u)
  }
  return s / (n * h * Math.sqrt(2 * Math.PI))
}

/**
 * Build the density surface of terminal returns over several horizons. Returns null when there is nothing finite
 * to draw (no paths, fewer than 2 steps, no finite S0).
 */
export function buildDensitySurface(paths: number[][], opts: DensitySurfaceOptions = {}): DensitySurface | null {
  const bins = Math.max(8, Math.floor(opts.bins ?? DENSITY_SURFACE_DEFAULTS.bins))
  const maxPaths = Math.max(1, Math.floor(opts.maxPaths ?? DENSITY_SURFACE_DEFAULTS.maxPaths))
  const use = paths.slice(0, maxPaths).filter((p) => Array.isArray(p) && p.length > 1)
  if (use.length === 0) return null
  const len = Math.min(...use.map((p) => p.length))
  const first = use.map((p) => p[0]).filter((x) => Number.isFinite(x)).sort((a, b) => a - b)
  const S0 = opts.S0 != null && Number.isFinite(opts.S0) ? opts.S0 : quantileSorted(first, 0.5)
  if (!Number.isFinite(S0) || S0 <= 0) return null
  const start = Math.min(Math.max(0, Math.floor(opts.startStep ?? DENSITY_SURFACE_DEFAULTS.startStep)), len - 1)
  const horizons = sampleSteps(len - 1 - start, opts.horizons ?? DENSITY_SURFACE_DEFAULTS.horizons).map((i) => i + start)

  const rows = horizons.map((h) => returnsAtStep(use, h, S0))
  const pooled = Float64Array.from(rows.flatMap((r) => Array.from(r)))
  if (pooled.length === 0) return null
  pooled.sort()

  let lo: number
  let hi: number
  if (opts.range === 'minmax') {
    const pad = 3 * Math.max(...rows.map((r) => silvermanBandwidth(r)), 0)
    lo = pooled[0] - pad
    hi = pooled[pooled.length - 1] + pad
  } else {
    const trim = Math.min(0.2, Math.max(0, opts.trim ?? DENSITY_SURFACE_DEFAULTS.trim))
    lo = quantileSorted(pooled, trim)
    hi = quantileSorted(pooled, 1 - trim)
  }
  if (!(hi > lo)) {
    const pad = Math.abs(lo) * 0.01 || 1
    lo -= pad
    hi += pad
  }
  const w = (hi - lo) / bins
  const returns = Array.from({ length: bins }, (_, i) => lo + (i + 0.5) * w)

  const z: number[][] = []
  const inWindow: number[] = []
  const p05: number[] = []
  const p50: number[] = []
  const p95: number[] = []
  const pUp: number[] = []
  const z50: number[] = []
  let zMax = 0
  for (const r of rows) {
    const n = r.length
    // Bandwidth floor of 0.75 bins keeps a degenerate (all-equal) row visible as one narrow ridge.
    const h = Math.max(silvermanBandwidth(r), 0.75 * w)
    const row = returns.map((x) => gaussianKde(r, h, x))
    for (const d of row) if (d > zMax) zMax = d
    z.push(row)
    let inside = 0
    let up = 0
    for (let i = 0; i < n; i++) {
      if (r[i] >= lo && r[i] <= hi) inside++
      if (r[i] > 0) up++
    }
    inWindow.push(n > 0 ? inside / n : 0)
    pUp.push(n > 0 ? up / n : Number.NaN)
    const med = quantileSorted(r, 0.5)
    p05.push(quantileSorted(r, 0.05))
    p50.push(med)
    p95.push(quantileSorted(r, 0.95))
    z50.push(gaussianKde(r, h, med))
  }
  return { horizons, returns, binWidth: w, z, zMax, inWindow, nPaths: use.length, S0, p05, p50, p95, pUp, z50 }
}

/** Area under row `row` of the surface (<= 1; about `inWindow[row]`). */
export function rowMass(s: DensitySurface, row: number): number {
  let sum = 0
  for (const d of s.z[row] ?? []) sum += d
  return sum * s.binWidth
}

/** Index of the return bin with the highest density in row `row`. */
export function peakReturnBin(s: DensitySurface, row: number): number {
  let best = 0
  let bv = -Infinity
  s.z[row]?.forEach((d, i) => {
    if (d > bv) {
      bv = d
      best = i
    }
  })
  return best
}

const pct = (v: number) => fmtPct(v / 100, { dp: 1, sign: 'always' })

/** Plain-language summary for aria-labels and captions. Numbers come from the surface only. */
export function densitySurfaceSummary(s: DensitySurface): string {
  const last = s.horizons.length - 1
  if (last < 0) return 'Return density by horizon: no data.'
  const h = s.horizons[last]
  return (
    `Return density by horizon: ${fmtInt(s.nPaths)} simulated paths, ${s.horizons.length} horizons up to ${h} trading days. ` +
    `At day ${h} the median return is ${pct(s.p50[last])} and 90% of paths end between ${pct(s.p05[last])} and ${pct(s.p95[last])}; ` +
    `${fmtPct(s.pUp[last], { dp: 0 })} finish above the starting price.`
  )
}

/** CSV rows (long format): horizon, return_pct, density. */
export function densitySurfaceRows(s: DensitySurface): unknown[][] {
  const rows: unknown[][] = [['horizon_steps', 'return_pct', 'density_per_pct']]
  s.horizons.forEach((h, i) => s.returns.forEach((r, j) => rows.push([h, r, s.z[i][j]])))
  return rows
}

/** `count` indices spread evenly over 0..last, both ends included, strictly increasing. */
export function sampleSteps(last: number, count: number): number[] {
  if (last <= 0) return [0]
  const n = Math.min(Math.max(2, Math.floor(count)), last + 1)
  const out: number[] = []
  for (let j = 0; j < n; j++) out.push(Math.round((j * last) / (n - 1)))
  return [...new Set(out)]
}

/** Linear-interpolated quantile (q in 0..1) of an ASCENDING array. NaN for an empty array. */
export function quantileSorted(sorted: ArrayLike<number>, q: number): number {
  const n = sorted.length
  if (n === 0) return Number.NaN
  if (n === 1) return sorted[0]
  const pos = Math.min(1, Math.max(0, q)) * (n - 1)
  const lo = Math.floor(pos)
  const hi = Math.min(n - 1, lo + 1)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

/** Silverman's rule of thumb: 0.9 * min(sd, IQR / 1.34) * n^(-1/5). 0 when the column has no spread. */
export function silvermanBandwidth(sorted: ArrayLike<number>): number {
  const n = sorted.length
  if (n < 2) return 0
  let mean = 0
  for (let i = 0; i < n; i++) mean += sorted[i]
  mean /= n
  let v = 0
  for (let i = 0; i < n; i++) v += (sorted[i] - mean) ** 2
  const sd = Math.sqrt(v / (n - 1))
  const iqr = quantileSorted(sorted, 0.75) - quantileSorted(sorted, 0.25)
  const spread = iqr > 0 ? Math.min(sd, iqr / 1.34) : sd
  return 0.9 * spread * Math.pow(n, -0.2)
}
