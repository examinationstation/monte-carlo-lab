/** Piecewise-uniform histogram maths: mass is spread uniformly inside each bin. */
export interface Hist {
  bin_edges: number[]
  counts: number[]
}

export function histTotal(h: Hist): number {
  return h.counts.reduce((a, b) => a + b, 0)
}

export function histBinWidth(h: Hist): number {
  let w = 0
  for (let i = 1; i < h.bin_edges.length; i++) w = Math.max(w, h.bin_edges[i] - h.bin_edges[i - 1])
  return w
}

/** P(X <= x). */
export function histCdf(h: Hist, x: number): number {
  const tot = histTotal(h)
  if (tot <= 0) return NaN
  let cum = 0
  for (let i = 0; i < h.counts.length; i++) {
    const lo = h.bin_edges[i]
    const hi = h.bin_edges[i + 1]
    if (x >= hi) cum += h.counts[i]
    else {
      if (x > lo && hi > lo) cum += (h.counts[i] * (x - lo)) / (hi - lo)
      break
    }
  }
  return cum / tot
}

/** Smallest x with CDF(x) = p (linear inside the bin). */
export function histQuantile(h: Hist, p: number): number {
  const tot = histTotal(h)
  if (tot <= 0) return NaN
  const target = Math.min(1, Math.max(0, p)) * tot
  let cum = 0
  for (let i = 0; i < h.counts.length; i++) {
    const c = h.counts[i]
    if (c > 0 && cum + c >= target) {
      const lo = h.bin_edges[i]
      return lo + ((h.bin_edges[i + 1] - lo) * (target - cum)) / c
    }
    cum += c
  }
  return h.bin_edges[h.bin_edges.length - 1]
}

/** E[X | X <= quantile(p)]. */
export function histTailMean(h: Hist, p: number): number {
  const tot = histTotal(h)
  if (tot <= 0 || !(p > 0)) return NaN
  const q = histQuantile(h, p)
  let mass = 0
  let sum = 0
  for (let i = 0; i < h.counts.length; i++) {
    const lo = h.bin_edges[i]
    const hi = h.bin_edges[i + 1]
    if (lo >= q) break
    const top = Math.min(hi, q)
    const m = hi > lo ? (h.counts[i] * (top - lo)) / (hi - lo) : h.counts[i]
    mass += m
    sum += m * ((lo + top) / 2)
  }
  return mass > 0 ? sum / mass : q
}

export interface VarCvar {
  confidence: number
  /** Price at the (1 - confidence) quantile */
  varPrice: number
  /** Mean price in the tail beyond VaR */
  cvarPrice: number
  /** Loss as a fraction of S0 (positive = loss), same sign convention as the API */
  varLoss: number
  cvarLoss: number
}

export function varCvar(h: Hist, confidence: number, S0: number): VarCvar {
  const p = 1 - confidence
  const varPrice = histQuantile(h, p)
  const cvarPrice = histTailMean(h, p)
  return { confidence, varPrice, cvarPrice, varLoss: (S0 - varPrice) / S0, cvarLoss: (S0 - cvarPrice) / S0 }
}

export interface ThresholdProbs {
  /** P(S_T >= target) */
  pAbove: number | null
  /** P(S_T <= stop) */
  pBelow: number | null
}

export function targetStopProbs(h: Hist, target: number | null, stop: number | null): ThresholdProbs {
  return {
    pAbove: target != null && Number.isFinite(target) ? 1 - histCdf(h, target) : null,
    pBelow: stop != null && Number.isFinite(stop) ? histCdf(h, stop) : null,
  }
}
