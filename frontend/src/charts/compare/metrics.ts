import type { Forecast, SimResult } from '../../api/client'

export interface EngineMetrics {
  engine: string
  var95: number
  cvar95: number
  pUp: number
  /** Median of the per-path max drawdown (RiskStats.max_drawdown_quantiles.p50) */
  maxDdMedian: number | undefined
  p01: number | undefined
  p99: number | undefined
  /** Realised annualised vol of the displayed paths; null when no display paths */
  annVol: number | null
}

/** Annualised vol from the pooled daily log returns of display_paths (the run's periods_per_year: 252 equity, 365 crypto). */
export function annualisedVol(r: SimResult): number | null {
  const ppy = r.data.periods_per_year > 0 ? r.data.periods_per_year : r.data.asset_class === 'crypto' ? 365 : 252
  let n = 0
  let s = 0
  let ss = 0
  for (const path of r.display_paths) {
    for (let i = 1; i < path.length; i++) {
      if (!(path[i] > 0) || !(path[i - 1] > 0)) continue
      const x = Math.log(path[i] / path[i - 1])
      n++
      s += x
      ss += x * x
    }
  }
  if (n < 2) return null
  const m = s / n
  const v = (ss - n * m * m) / (n - 1)
  return Math.sqrt(Math.max(0, v) * ppy)
}

export function engineMetrics(r: SimResult): EngineMetrics {
  const last = (a?: number[]) => (a && a.length ? a[a.length - 1] : undefined)
  return {
    engine: r.engine,
    var95: r.stats.var95,
    cvar95: r.stats.cvar95,
    pUp: r.stats.p_up,
    maxDdMedian: r.stats.max_drawdown_quantiles?.p50,
    p01: last(r.quantiles.p01),
    p99: last(r.quantiles.p99),
    annVol: annualisedVol(r),
  }
}

export type Verdict = 'better' | 'worse' | 'not_significant' | 'baseline' | 'unavailable'

/**
 * A row is "better than random walk" only when the Diebold Mariano p value is below 0.05
 * AND its CRPS is lower. Significantly worse is reported as such. Everything else is "not significant".
 */
export function dmVerdict(s: Forecast['scores'][number]): Verdict {
  if (s.model === 'random_walk') return 'baseline'
  if (s.dm_pvalue == null || !Number.isFinite(s.dm_pvalue)) return 'unavailable'
  if (s.dm_pvalue < 0.05) return s.beats_random_walk ? 'better' : 'worse'
  return 'not_significant'
}

export const VERDICT_TEXT: Record<Verdict, string> = {
  better: 'Better than random walk',
  worse: 'Significantly worse than random walk',
  not_significant: 'Not significantly different from a random walk',
  baseline: 'Baseline',
  unavailable: 'Diebold Mariano test unavailable',
}

/** Binomial SE of a coverage estimate (origins overlap, so the true SE is larger). */
export function coverageSE(cov: number | null | undefined, n: number): number | null {
  if (cov == null || !(n > 0)) return null
  return Math.sqrt((cov * (1 - cov)) / n)
}
