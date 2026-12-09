/** Histogram bin selection: which display paths end in a chosen price range, and how big that range is. Pure. */
import type { Hist } from '../distribution/histMath'
import type { SelectedRange } from '../../state/simStore'

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** Whether a price falls in the selected range: [lo, hi), or [lo, hi] when the range is the last bin. */
function inRange(v: number, r: SelectedRange): boolean {
  return v >= r.lo && (r.last ? v <= r.hi : v < r.hi)
}

/**
 * Indices of the paths whose last finite value lies in the range. A path with no finite value never matches.
 * An empty path list gives an empty result.
 */
export function pathsEndingIn(paths: number[][], r: SelectedRange): number[] {
  const out: number[] = []
  for (let i = 0; i < paths.length; i++) {
    const p = paths[i]
    if (!Array.isArray(p)) continue
    let end: number | null = null
    for (let j = p.length - 1; j >= 0; j--) {
      if (finite(p[j])) {
        end = p[j]
        break
      }
    }
    if (end != null && inRange(end, r)) out.push(i)
  }
  return out
}

/**
 * Share of ALL simulated paths that end in the bin (counts over the total). NaN when the histogram has no paths or the bin
 * does not exist, so the caller shows MISSING rather than an invented share.
 */
export function rangeShare(hist: Hist, r: SelectedRange): number {
  const total = hist.counts.reduce((a, b) => a + b, 0)
  if (!(total > 0)) return NaN
  if (!Number.isInteger(r.bin) || r.bin < 0 || r.bin >= hist.counts.length) return NaN
  return hist.counts[r.bin] / total
}

/** The price range of one bin. The first bin is [lo, hi) like the others; the last bin includes its upper edge. Out of range bins clamp. */
export function rangeFromBin(hist: Hist, bin: number): SelectedRange {
  const n = hist.counts.length
  const b = Math.min(Math.max(Math.trunc(Number.isFinite(bin) ? bin : 0), 0), Math.max(0, n - 1))
  return {
    lo: hist.bin_edges[b],
    hi: hist.bin_edges[b + 1],
    bin: b,
    last: b === n - 1,
  }
}
