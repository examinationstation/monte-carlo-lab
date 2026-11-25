/** Bounds for the client-side density surface (the work is O(paths x timeBins)). */
export const CLOUD_MAX_PATHS = 500
export const CLOUD_MAX_STEPS = 2521
export const CLOUD_PRICE_BINS = 60
export const CLOUD_MAX_TIME_BINS = 252
export const CLOUD_OVERLAY_PATHS = 40

export interface DensityGrid {
  /** Step index of each time column (down-sampled, ascending, includes first and last step). */
  steps: number[]
  /** Price at the centre of each price bin. */
  prices: number[]
  /** z[priceBin][timeBin]: share of paths in the bin ('sum', columns sum to 1) or share of the column's tallest bin ('peak'). */
  z: number[][]
  /** Price bin edges (length bins + 1). */
  edges: number[]
  nPaths: number
}

export interface DensityOptions {
  priceBins?: number
  maxTimeBins?: number
  maxPaths?: number
  maxSteps?: number
  /** First step drawn. 1 skips t=0, where every path sits at S0 (a single spike). Default 0. */
  startStep?: number
  /** 'sum': each column sums to 1 (share of paths). 'peak': each column's tallest bin is 1. Default 'sum'. */
  normalise?: 'sum' | 'peak'
}

/** `count` indices spread evenly over 0..last, always including both ends. */
export function sampleIndices(last: number, count: number): number[] {
  if (last <= 0) return [0]
  const n = Math.min(count, last + 1)
  if (n <= 1) return [0]
  const out: number[] = []
  for (let j = 0; j < n; j++) out.push(Math.round((j * last) / (n - 1)))
  return out
}

/**
 * 2-D histogram of price per time step, normalised per step (each column sums to 1).
 * Price range is the min..max of the sampled cells, shared by all columns so columns are comparable.
 * Returns null when there is nothing finite to bin.
 */
export function computeDensity(paths: number[][], opts: DensityOptions = {}): DensityGrid | null {
  const bins = Math.max(1, Math.floor(opts.priceBins ?? CLOUD_PRICE_BINS))
  const maxT = Math.max(1, Math.floor(opts.maxTimeBins ?? CLOUD_MAX_TIME_BINS))
  const maxP = Math.max(1, Math.floor(opts.maxPaths ?? CLOUD_MAX_PATHS))
  const maxS = Math.max(2, Math.floor(opts.maxSteps ?? CLOUD_MAX_STEPS))
  const use = paths.slice(0, maxP).filter((p) => p.length > 0).map((p) => (p.length > maxS ? p.slice(0, maxS) : p))
  if (use.length === 0) return null
  const len = Math.min(...use.map((p) => p.length))
  const start = Math.min(Math.max(0, Math.floor(opts.startStep ?? 0)), Math.max(0, len - 2))
  const steps = sampleIndices(len - 1 - start, maxT).map((i) => i + start)
  let lo = Infinity
  let hi = -Infinity
  for (const p of use) {
    for (const s of steps) {
      const v = p[s]
      if (Number.isFinite(v)) {
        if (v < lo) lo = v
        if (v > hi) hi = v
      }
    }
  }
  if (!Number.isFinite(lo)) return null
  if (hi === lo) {
    // Degenerate (all equal): widen so the single value sits in a middle bin.
    const pad = Math.abs(lo) * 0.01 || 1
    lo -= pad
    hi += pad
  }
  const width = (hi - lo) / bins
  const edges = Array.from({ length: bins + 1 }, (_, i) => lo + i * width)
  const counts = Array.from({ length: bins }, () => new Float64Array(steps.length))
  const totals = new Float64Array(steps.length)
  for (const p of use) {
    for (let t = 0; t < steps.length; t++) {
      const v = p[steps[t]]
      if (!Number.isFinite(v)) continue
      let b = Math.floor((v - lo) / width)
      if (b >= bins) b = bins - 1 // the max value lands in the last (closed) bin
      if (b < 0) b = 0
      counts[b][t] += 1
      totals[t] += 1
    }
  }
  const peak = new Float64Array(steps.length)
  for (const row of counts) for (let t = 0; t < steps.length; t++) if (row[t] > peak[t]) peak[t] = row[t]
  const denom = opts.normalise === 'peak' ? peak : totals
  const z = counts.map((row) => Array.from(row, (c, t) => (denom[t] > 0 ? c / denom[t] : 0)))
  return {
    steps,
    prices: edges.slice(0, bins).map((e) => e + width / 2),
    z,
    edges,
    nPaths: use.length,
  }
}

/** Evenly spaced subsample of paths for the line overlay, each down-sampled in time. */
export function overlayPaths(paths: number[][], count = CLOUD_OVERLAY_PATHS, maxPoints = 120): { steps: number[]; ys: number[][] } {
  const take = Math.min(count, paths.length)
  if (take === 0) return { steps: [], ys: [] }
  const len = Math.min(...paths.slice(0, CLOUD_MAX_PATHS).map((p) => p.length))
  const steps = sampleIndices(len - 1, maxPoints)
  const pick = take === 1 ? [0] : Array.from({ length: take }, (_, i) => Math.round((i * (Math.min(paths.length, CLOUD_MAX_PATHS) - 1)) / (take - 1)))
  return { steps, ys: pick.map((i) => steps.map((s) => paths[i][s])) }
}

const densityCache = new WeakMap<number[][], DensityGrid | null>()

/** computeDensity with the cloud's options, memoised per paths array (one result = one array). */
export function cachedCloudDensity(paths: number[][]): DensityGrid | null {
  if (densityCache.has(paths)) return densityCache.get(paths) ?? null
  const g = computeDensity(paths, { startStep: 1, normalise: 'peak' })
  densityCache.set(paths, g)
  return g
}
