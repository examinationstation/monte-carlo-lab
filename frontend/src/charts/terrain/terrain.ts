/**
 * Probability terrain maths (pure, no React, no Plotly): the density of simulated prices at every day.
 *
 * Input is the path matrix the API returns (`display_paths`: paths x (horizon + 1) prices).
 * For each sampled day the prices are binned on one shared grid and smoothed with a Gaussian kernel whose
 * width follows Silverman's rule for that day (narrow early, wide late), so the surface is a proper
 * probability density per price unit: each column integrates to the share of paths inside the price window (<= 1).
 *
 * Nothing here is invented: every number is computed from the paths that were passed in.
 */

export const TERRAIN_DEFAULTS = {
  priceBins: 90,
  maxTimeBins: 90,
  maxPaths: 2000,
  startStep: 1,
  trim: 0.005,
} as const

export interface TerrainOptions {
  /** Price bins (default 90). */
  priceBins?: number
  /** At most this many day columns (default 90); always includes the first and last used step. */
  maxTimeBins?: number
  /** Use at most this many paths (default 2000). */
  maxPaths?: number
  /**
   * First step drawn. A number is used as given (default 1: step 0 is a single spike at S0 for every path).
   * 'auto' skips the early-day needle (every path still near S0 makes a tall narrow ridge that dwarfs the rest):
   * start = max(1, round(lastStep / 12)), e.g. day 10 for a 126-day horizon, day 21 for 252.
   */
  startStep?: number | 'auto'
  /** 'trim': window = pooled [trim, 1 - trim] quantiles (default); 'minmax': the full range of the sampled prices. */
  range?: 'trim' | 'minmax'
  /** Tail share dropped at each end for range 'trim' (default 0.005). */
  trim?: number
  /** Multiply the Silverman bandwidth (default 1). 0 = no smoothing beyond the bin width. */
  bandwidth?: number
}

export interface TerrainRidge {
  /** 5th percentile price of each column. */
  p05: number[]
  /** Median price of each column. */
  p50: number[]
  /** 95th percentile price of each column. */
  p95: number[]
  /** Density (per price unit) at the median, per column. */
  z50: number[]
}

export interface Terrain {
  /** Step index of each column (ascending). */
  steps: number[]
  /** Price at the centre of each bin. */
  prices: number[]
  /** Bin edges (length bins + 1). */
  edges: number[]
  binWidth: number
  /** z[priceBin][column]: probability density per price unit. */
  z: number[][]
  zMax: number
  /** Share of each column's paths that fall inside the price window (1 when range is 'minmax'). */
  inWindow: number[]
  nPaths: number
  ridge: TerrainRidge
}

/** The first step drawn for `startStep: 'auto'`: about a twelfth of the horizon, at least 1. */
export function autoStartStep(lastStep: number): number {
  return Math.max(1, Math.round(lastStep / 12))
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

/** Discrete Gaussian kernel (sigma in bins), normalised to sum 1. */
function kernel(sigmaBins: number): Float64Array {
  const radius = Math.max(1, Math.ceil(3 * sigmaBins))
  const k = new Float64Array(2 * radius + 1)
  let sum = 0
  for (let i = -radius; i <= radius; i++) {
    const w = Math.exp(-0.5 * (i / sigmaBins) ** 2)
    k[i + radius] = w
    sum += w
  }
  for (let i = 0; i < k.length; i++) k[i] /= sum
  return k
}

/**
 * Density terrain of `paths` (rows = paths, columns = steps). Returns null when there is nothing finite to bin
 * (no paths, fewer than 2 steps after `startStep`, or no finite prices).
 */
export function buildTerrain(paths: number[][], opts: TerrainOptions = {}): Terrain | null {
  const bins = Math.max(4, Math.floor(opts.priceBins ?? TERRAIN_DEFAULTS.priceBins))
  const maxCols = Math.max(2, Math.floor(opts.maxTimeBins ?? TERRAIN_DEFAULTS.maxTimeBins))
  const maxPaths = Math.max(1, Math.floor(opts.maxPaths ?? TERRAIN_DEFAULTS.maxPaths))
  const bwScale = Math.max(0, opts.bandwidth ?? 1)
  const use = paths.slice(0, maxPaths).filter((p) => Array.isArray(p) && p.length > 1)
  if (use.length === 0) return null
  const len = Math.min(...use.map((p) => p.length))
  const requested = opts.startStep === 'auto' ? autoStartStep(len - 1) : Math.floor(opts.startStep ?? TERRAIN_DEFAULTS.startStep)
  const start = Math.min(Math.max(0, requested), len - 1)
  const steps = sampleSteps(len - 1 - start, maxCols).map((i) => i + start)

  // Sorted finite values per column.
  const cols: Float64Array[] = steps.map((s) => {
    const v: number[] = []
    for (const p of use) {
      const x = p[s]
      if (Number.isFinite(x)) v.push(x)
    }
    const a = Float64Array.from(v)
    a.sort()
    return a
  })
  const pooled = Float64Array.from(cols.flatMap((c) => Array.from(c)))
  if (pooled.length === 0) return null
  pooled.sort()

  let lo: number
  let hi: number
  if (opts.range === 'minmax') {
    lo = pooled[0]
    hi = pooled[pooled.length - 1]
  } else {
    const trim = Math.min(0.2, Math.max(0, opts.trim ?? TERRAIN_DEFAULTS.trim))
    lo = quantileSorted(pooled, trim)
    hi = quantileSorted(pooled, 1 - trim)
  }
  if (!(hi > lo)) {
    const pad = Math.abs(lo) * 0.01 || 1
    lo -= pad
    hi += pad
  }
  const w = (hi - lo) / bins
  const edges = Array.from({ length: bins + 1 }, (_, i) => lo + i * w)
  const prices = Array.from({ length: bins }, (_, i) => lo + (i + 0.5) * w)

  const z: number[][] = Array.from({ length: bins }, () => new Array<number>(cols.length).fill(0))
  const inWindow: number[] = []
  const ridge: TerrainRidge = { p05: [], p50: [], p95: [], z50: [] }
  let zMax = 0

  cols.forEach((col, t) => {
    const n = col.length
    const counts = new Float64Array(bins)
    let inside = 0
    for (let i = 0; i < n; i++) {
      const v = col[i]
      if (v < lo || v > hi) continue
      const b = Math.min(bins - 1, Math.floor((v - lo) / w))
      counts[b] += 1
      inside += 1
    }
    inWindow.push(n > 0 ? inside / n : 0)
    const sigmaBins = Math.max(0.75, (silvermanBandwidth(col) * bwScale) / w)
    const k = kernel(sigmaBins)
    const r = (k.length - 1) / 2
    const dens = new Float64Array(bins)
    for (let b = 0; b < bins; b++) {
      const c = counts[b]
      if (c === 0) continue
      for (let j = Math.max(0, b - r); j <= Math.min(bins - 1, b + r); j++) dens[j] += c * k[j - b + r]
    }
    const norm = n > 0 ? 1 / (n * w) : 0
    for (let b = 0; b < bins; b++) {
      const d = dens[b] * norm
      z[b][t] = d
      if (d > zMax) zMax = d
    }
    const med = quantileSorted(col, 0.5)
    ridge.p05.push(quantileSorted(col, 0.05))
    ridge.p50.push(med)
    ridge.p95.push(quantileSorted(col, 0.95))
    ridge.z50.push(densityAt(prices, dens, norm, med))
  })

  return { steps, prices, edges, binWidth: w, z, zMax, inWindow, nPaths: use.length, ridge }
}

/** Linear interpolation of a binned density at price `x` (0 outside the bin centres). */
function densityAt(prices: number[], dens: Float64Array, norm: number, x: number): number {
  if (!Number.isFinite(x) || x < prices[0] || x > prices[prices.length - 1]) return 0
  const w = prices[1] - prices[0]
  const f = (x - prices[0]) / w
  const i = Math.min(prices.length - 2, Math.floor(f))
  const a = dens[i] * norm
  const b = dens[i + 1] * norm
  return a + (b - a) * (f - i)
}

/** Area under column `t` of the terrain (<= 1; equals `inWindow[t]` up to kernel truncation at the window edges). */
export function columnMass(terrain: Terrain, t: number): number {
  let s = 0
  for (const row of terrain.z) s += row[t] ?? 0
  return s * terrain.binWidth
}

/** Index of the price bin with the highest density in column `t`. */
export function peakBin(terrain: Terrain, t: number): number {
  let best = 0
  let bv = -Infinity
  terrain.z.forEach((row, i) => {
    if (row[t] > bv) {
      bv = row[t]
      best = i
    }
  })
  return best
}

const money = (v: number) => `$${v.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`

/** Plain-language summary of a terrain for aria-labels and captions. Numbers come from the terrain only. */
export function terrainSummary(t: Terrain, label = 'Probability terrain'): string {
  const last = t.steps.length - 1
  if (last < 0) return `${label}: no data.`
  const day = t.steps[last]
  return (
    `${label}: density of ${t.nPaths.toLocaleString('en-US')} simulated paths over ${day} trading days. ` +
    `On day ${day} the median price is ${money(t.ridge.p50[last])} and 90% of paths end between ` +
    `${money(t.ridge.p05[last])} and ${money(t.ridge.p95[last])}.`
  )
}
