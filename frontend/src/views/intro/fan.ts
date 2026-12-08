/**
 * A tiny client side fan of simulated price paths for the Welcome page illustration.
 * Everything here is seeded and deterministic: the same seed gives the same paths. It is an illustration, not market data.
 */

/** mulberry32: a small seeded PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A standard normal draw (Box Muller) from a uniform generator. */
export function gaussian(rnd: () => number): number {
  const u = Math.max(rnd(), 1e-12)
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd())
}

export const TRADING_DAYS = 252

/** Standard normal shocks, `nPaths` rows of `steps` values, from one seed. They stay fixed while the sliders move. */
export function shocks(nPaths: number, steps: number, seed: number): Float32Array[] {
  const rnd = mulberry32(seed)
  return Array.from({ length: nPaths }, () => {
    const row = new Float32Array(steps)
    for (let i = 0; i < steps; i++) row[i] = gaussian(rnd)
    return row
  })
}

/**
 * Geometric Brownian Motion paths from fixed shocks. `mu` and `sigma` are annual (arithmetic drift, volatility); one step is
 * one trading day. Each path has `steps + 1` points and starts at `s0`.
 */
export function gbmPaths(z: Float32Array[], s0: number, mu: number, sigma: number): Float32Array[] {
  const dt = 1 / TRADING_DAYS
  const drift = (mu - 0.5 * sigma * sigma) * dt
  const vol = sigma * Math.sqrt(dt)
  return z.map((row) => {
    const out = new Float32Array(row.length + 1)
    let x = Math.log(s0)
    out[0] = s0
    for (let i = 0; i < row.length; i++) {
      x += drift + vol * row[i]
      out[i + 1] = Math.exp(x)
    }
    return out
  })
}

/** The q quantile (0 to 1) of a sorted array, by linear interpolation. */
export function quantileSorted(sorted: ArrayLike<number>, q: number): number {
  const n = sorted.length
  if (n === 0) return NaN
  const pos = Math.min(1, Math.max(0, q)) * (n - 1)
  const lo = Math.floor(pos)
  const hi = Math.min(n - 1, lo + 1)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

export interface Band {
  p05: Float32Array
  p50: Float32Array
  p95: Float32Array
}

/** Per step 5th, 50th and 95th percentiles across paths. */
export function bandOf(paths: Float32Array[]): Band {
  const len = paths[0]?.length ?? 0
  const p05 = new Float32Array(len)
  const p50 = new Float32Array(len)
  const p95 = new Float32Array(len)
  const col = new Float64Array(paths.length)
  for (let t = 0; t < len; t++) {
    for (let k = 0; k < paths.length; k++) col[k] = paths[k][t]
    col.sort()
    p05[t] = quantileSorted(col, 0.05)
    p50[t] = quantileSorted(col, 0.5)
    p95[t] = quantileSorted(col, 0.95)
  }
  return { p05, p50, p95 }
}

/** Share of paths that finish above their start. */
export function chanceOfGain(paths: Float32Array[]): number {
  if (!paths.length) return 0
  let up = 0
  for (const p of paths) if (p[p.length - 1] > p[0]) up++
  return up / paths.length
}

/** Known answer: under GBM the median end price is s0 * exp((mu - sigma^2 / 2) * years). */
export function theoreticalMedian(s0: number, mu: number, sigma: number, steps: number): number {
  return s0 * Math.exp((mu - 0.5 * sigma * sigma) * (steps / TRADING_DAYS))
}
