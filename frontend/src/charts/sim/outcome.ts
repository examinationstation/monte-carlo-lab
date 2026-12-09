/** Outcome numbers of one run: percentile prices and the two probabilities shown beside the histogram. */
import type { SimResult } from '../../api/client'
import { histCdf, histQuantile, type Hist } from '../distribution/histMath'

/** Percentiles offered by the histogram's select. 5, 25, 50, 75 and 95 come from the last column of `quantiles`; the rest from the histogram. */
export const PERCENTILE_CHOICES = [5, 10, 25, 50, 75, 90, 95]

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** A usable histogram (edges one longer than counts, at least one bin), or null. */
export function asHist(h: unknown): Hist | null {
  const x = h as { bin_edges?: unknown; counts?: unknown } | null | undefined
  if (!x || !Array.isArray(x.bin_edges) || !Array.isArray(x.counts)) return null
  if (x.counts.length === 0 || x.bin_edges.length !== x.counts.length + 1) return null
  if (!x.bin_edges.every(finite) || !x.counts.every(finite)) return null
  return { bin_edges: x.bin_edges as number[], counts: x.counts as number[] }
}

const key = (p: number) => `p${String(p).padStart(2, '0')}`

/** End price at a percentile: the last step of the matching quantile column, else read off the histogram. */
export function percentilePrice(quantiles: Record<string, number[]>, hist: Hist | null, p: number): number | null {
  const col = quantiles[key(p)]
  if (Array.isArray(col) && col.length > 0 && finite(col[col.length - 1])) return col[col.length - 1]
  if (!hist) return null
  const v = histQuantile(hist, p / 100)
  return finite(v) ? v : null
}

/** Chance to end at or below the start: 1 minus the backend's p_up (which counts end above start). */
export function probAtOrBelowStart(stats: SimResult['stats'] | undefined): number | null {
  const p = stats?.p_up
  return finite(p) ? Math.min(1, Math.max(0, 1 - p)) : null
}

/** Chance to end below a price, read off the histogram (so it is an estimate, and labelled so). */
export function probBelow(hist: Hist | null, price: number | null | undefined): number | null {
  if (!hist || !finite(price)) return null
  const v = histCdf(hist, price)
  return finite(v) ? v : null
}
